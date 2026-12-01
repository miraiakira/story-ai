import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoryGenerationService } from '../apps/web/src/server/services/story-generation-service';
import { mockCandidates } from '../packages/ai/src/mock';
import { StoryProposalSchema } from '../packages/ai/src/schemas';
import type { StoryProvider } from '../packages/ai/src/provider';
const id = 'aef2ec27-884f-4c3e-9059-81f77e889160';
const brief = {
  storyIdea: '一个修复旧钟表的人收到来自未来的信件',
  genre: '科幻',
  targetLength: '一万字',
  styleRequirements: '',
};
function setup(
  generate: StoryProvider['generate'] = async (input) => mockCandidates(input),
) {
  const repository = {
    getProject: vi.fn().mockResolvedValue({ id }),
    startRun: vi.fn().mockResolvedValue('run'),
    finishRun: vi.fn().mockResolvedValue(undefined),
    saveProposal: vi.fn(),
  };
  const provider: StoryProvider = {
    name: 'mock',
    model: 'mock-story-v1',
    generate,
  };
  return {
    repository,
    service: new StoryGenerationService(repository, provider, 100),
  };
}
afterEach(() => vi.useRealTimers());
describe('StoryGenerationService', () => {
  it('三个方案只调用一次Provider，并保留独立输入快照', async () => {
    const generate = vi.fn(async (input) => {
      const batch = mockCandidates(input);
      input.genre = '不应污染提交快照';
      return batch;
    });
    const { service, repository } = setup(generate);
    const result = await service.generate(id, brief);
    expect(generate).toHaveBeenCalledOnce();
    expect(result.brief.genre).toBe(brief.genre);
    expect(repository.startRun).toHaveBeenCalledOnce();
  });
  it.each([1, 2, 4])(
    '供应商返回%s份时整组失败，不自动补请求',
    async (count) => {
      const batch = mockCandidates(brief);
      const generate = vi.fn(async () => ({
        candidates: Array.from(
          { length: count },
          (_, index) => batch.candidates[index % 3],
        ),
      }));
      const { service, repository } = setup(generate);
      await expect(service.generate(id, brief)).rejects.toMatchObject({
        code: 'AI_OUTPUT_INVALID',
      });
      expect(generate).toHaveBeenCalledOnce();
      expect(repository.saveProposal).not.toHaveBeenCalled();
    },
  );
  it.each([
    'AI_AUTH_ERROR',
    'AI_BALANCE_ERROR',
    'AI_ACCESS_ERROR',
    'AI_REQUEST_ERROR',
    'AI_RATE_LIMIT',
    'AI_NETWORK_ERROR',
  ])('安全分类%s返回明确反馈并记录，不保存正式内容', async (code) => {
    const { service, repository } = setup(async () => {
      throw new Error(code);
    });
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code,
      status: 502,
    });
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run',
      'failed',
      expect.any(Number),
      code,
    );
    expect(repository.saveProposal).not.toHaveBeenCalled();
  });
  it('成功路径记录状态、返回候选输入快照，且不保存正式提案', async () => {
    const { repository, service } = setup();
    const result = await service.generate(id, brief);
    expect(result.candidates).toHaveLength(3);
    for (const candidate of result.candidates)
      expect(StoryProposalSchema.safeParse(candidate.content).success).toBe(
        true,
      );
    expect(result.brief).toEqual(brief);
    expect(repository.startRun).toHaveBeenCalledWith(
      id,
      'mock',
      'mock-story-v1',
    );
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run',
      'succeeded',
      expect.any(Number),
      null,
    );
    expect(repository.saveProposal).not.toHaveBeenCalled();
  });
  it('非法输出失败并记录，且不写正式提案', async () => {
    const { repository, service } = setup(async () => ({ title: '错误结构' }));
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code: 'AI_OUTPUT_INVALID',
    });
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run',
      'failed',
      expect.any(Number),
      'AI_OUTPUT_INVALID',
    );
    expect(repository.saveProposal).not.toHaveBeenCalled();
  });
  it('超时取消信号向 Provider 传播', async () => {
    vi.useFakeTimers();
    let observed: AbortSignal | undefined;
    const { service, repository } = setup(
      (_input, signal) =>
        new Promise((_resolve, reject) => {
          observed = signal;
          signal.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        }),
    );
    const promise = service.generate(id, brief);
    const assertion = expect(promise).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(101);
    await assertion;
    expect(observed?.aborted).toBe(true);
    expect(repository.finishRun).toHaveBeenCalledWith(
      'run',
      'failed',
      expect.any(Number),
      'AI_TIMEOUT',
    );
    expect(repository.saveProposal).not.toHaveBeenCalled();
  });
  it('Provider 异常映射为可控错误', async () => {
    const { service, repository } = setup(async () => {
      throw new Error('secret/raw-vendor-error');
    });
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
      message: '生成服务暂时不可用，请稍后重试',
    });
    expect(repository.saveProposal).not.toHaveBeenCalled();
  });
  it('最终记录失败不能返回成功', async () => {
    const { service, repository } = setup();
    repository.finishRun.mockRejectedValue(new Error('db'));
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code: 'GENERATION_RECORD_ERROR',
    });
  });
  it('无法创建记录时不调用 Provider', async () => {
    const generate = vi.fn();
    const { service, repository } = setup(generate);
    repository.startRun.mockRejectedValue(new Error('db'));
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code: 'GENERATION_RECORD_ERROR',
    });
    expect(generate).not.toHaveBeenCalled();
  });
  it('项目不存在不创建生成记录', async () => {
    const { service, repository } = setup();
    repository.getProject.mockResolvedValue(null);
    await expect(service.generate(id, brief)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
    expect(repository.startRun).not.toHaveBeenCalled();
  });
});
