import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutlineGenerationService } from '../apps/web/src/server/services/outline-generation-service';
import { mockOutline } from '../packages/ai/src/mock-outline';
import type { OutlineProvider } from '../packages/ai/src/provider';
import {
  projectId,
  proposal,
  parameters,
  source,
  runId,
  outline,
} from './outline-fixtures';
function setup(
  generateOutline: OutlineProvider['generateOutline'] = async (input) =>
    mockOutline(input),
) {
  const repository = {
    getProject: vi.fn().mockResolvedValue({ id: projectId }),
    getProposal: vi.fn().mockResolvedValue(structuredClone(proposal)),
    startRun: vi.fn().mockResolvedValue(runId),
    finishRun: vi.fn().mockResolvedValue(undefined),
    save: vi.fn(),
  };
  const provider: OutlineProvider = {
    name: 'mock',
    model: 'mock-outline-v1',
    generateOutline: vi.fn(generateOutline),
  };
  return {
    repository,
    provider,
    service: new OutlineGenerationService(repository, provider, 100),
  };
}
afterEach(() => vi.useRealTimers());
describe('大纲生成 Service', () => {
  it('只使用正式提案快照，成功仅返回候选并记录成功，不调用正式保存', async () => {
    const { service, provider, repository } = setup();
    const result = await service.generate(projectId, parameters);
    expect(provider.generateOutline).toHaveBeenCalledWith(
      source,
      expect.any(AbortSignal),
    );
    expect(repository.startRun).toHaveBeenCalledWith(
      projectId,
      'mock',
      'mock-outline-v1',
      source,
    );
    expect(result).toMatchObject({
      content: outline,
      generationRunId: runId,
      sourceProposalVersion: 1,
      isOutdated: false,
    });
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'succeeded',
      expect.any(Number),
      null,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('无正式提案时不创建记录或请求模型', async () => {
    const { service, repository, provider } = setup();
    repository.getProposal.mockResolvedValue(null);
    await expect(service.generate(projectId, parameters)).rejects.toMatchObject(
      { code: 'PROPOSAL_REQUIRED' },
    );
    expect(repository.startRun).not.toHaveBeenCalled();
    expect(provider.generateOutline).not.toHaveBeenCalled();
  });
  it('拒绝客户端伪造来源，不能覆盖数据库提案输入', async () => {
    const { service, provider } = setup();
    await expect(
      service.generate(projectId, {
        ...parameters,
        sourceProposalVersion: 99,
        sourceProposalContent: { title: '伪造提案' },
      }),
    ).rejects.toThrow();
    expect(provider.generateOutline).not.toHaveBeenCalled();
  });
  it.each([
    { title: '不完整输出' },
    mockOutline({
      ...source,
      generationInput: { ...parameters, chapterCount: 4 },
    }),
    {
      ...outline,
      chapters: outline.chapters.map((chapter) => ({
        ...chapter,
        chapterNumber: 1,
      })),
    },
  ])('非法结构、数量或编号均标记失败，不保存正式大纲 %#', async (output) => {
    const { service, repository } = setup(async () => output);
    await expect(service.generate(projectId, parameters)).rejects.toMatchObject(
      { code: 'AI_OUTPUT_INVALID' },
    );
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'failed',
      expect.any(Number),
      'AI_OUTPUT_INVALID',
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('生成期间正式提案更新，保留旧快照并标记过时', async () => {
    const { service, repository } = setup();
    repository.getProposal
      .mockResolvedValueOnce(proposal)
      .mockResolvedValueOnce({
        ...proposal,
        version: 2,
        content: { ...proposal.content, theme: '新主题' },
      });
    await expect(
      service.generate(projectId, parameters),
    ).resolves.toMatchObject({
      sourceProposalVersion: 1,
      sourceProposalContent: proposal.content,
      currentProposalVersion: 2,
      isOutdated: true,
    });
  });
  it('开始记录失败时不调用 Provider', async () => {
    const { service, repository, provider } = setup();
    repository.startRun.mockRejectedValue(new Error('db'));
    await expect(service.generate(projectId, parameters)).rejects.toMatchObject(
      { code: 'GENERATION_RECORD_ERROR' },
    );
    expect(provider.generateOutline).not.toHaveBeenCalled();
  });
  it('结束记录失败不能伪装成功', async () => {
    const { service, repository } = setup();
    repository.finishRun.mockRejectedValue(new Error('db'));
    await expect(service.generate(projectId, parameters)).rejects.toMatchObject(
      { code: 'GENERATION_RECORD_ERROR' },
    );
  });
  it('超时取消传递给 Provider，并记录失败', async () => {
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
    const assertion = expect(
      service.generate(projectId, parameters),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(101);
    await assertion;
    expect(observed?.aborted).toBe(true);
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'failed',
      expect.any(Number),
      'AI_TIMEOUT',
    );
  });
});
