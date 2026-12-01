import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChapterGenerationService } from '../apps/web/src/server/services/chapter-generation-service';
import { AppError } from '../apps/web/src/server/services/errors';
import type { ChapterProvider } from '../packages/ai/src/provider';
import { mockChapter } from '../packages/ai/src/mock-chapter';
import {
  identity,
  request,
  source,
  savedOutline,
  currentStatus,
  runId,
  makeSaved,
  savedText,
} from './chapter-fixtures';
function setup(
  generateChapter: ChapterProvider['generateChapter'] = async (input) =>
    mockChapter(input),
) {
  const repository = {
    generationContext: vi
      .fn()
      .mockResolvedValue({ outline: savedOutline, previous: null }),
    startRun: vi.fn().mockResolvedValue(runId),
    finishRun: vi.fn().mockResolvedValue(undefined),
    status: vi.fn().mockResolvedValue(currentStatus),
    save: vi.fn(),
  };
  const provider: ChapterProvider = {
    name: 'mock',
    model: 'mock-chapter-v1',
    generateChapter: vi.fn(generateChapter),
  };
  return {
    repository,
    provider,
    service: new ChapterGenerationService(repository, provider, 100),
  };
}
afterEach(() => vi.useRealTimers());
describe('章节正文生成 Service', () => {
  it('改稿使用服务器读取的原稿并绑定其编辑版本', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      original: savedText,
    });
    const result = await service.generate(identity, {
      mode: 'revision',
      baseVersion: 1,
      instructions: '缩短开场对白',
    });
    expect(result.source.revision).toEqual({
      baseTextId: savedText.id,
      baseVersion: 1,
      instructions: '缩短开场对白',
    });
    expect(provider.generateChapter).toHaveBeenCalledWith(
      result.source,
      expect.any(AbortSignal),
      savedText.content,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('改稿原稿已更新时不创建记录、不调用模型', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      original: { ...savedText, version: 2 },
    });
    await expect(
      service.generate(identity, {
        mode: 'revision',
        baseVersion: 1,
        instructions: '缩短开场对白',
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(repository.startRun).not.toHaveBeenCalled();
    expect(provider.generateChapter).not.toHaveBeenCalled();
  });
  it('成功返回单份候选、可信快照和记录ID，不调用正式保存', async () => {
    const { service, repository, provider } = setup();
    const result = await service.generate(identity, request);
    expect(result).toMatchObject({
      identity,
      source,
      generationRunId: runId,
      provider: 'mock',
    });
    expect(result.content.body.length).toBeGreaterThanOrEqual(200);
    expect(provider.generateChapter).toHaveBeenCalledOnce();
    expect(repository.startRun).toHaveBeenCalledWith(
      identity,
      'mock',
      'mock-chapter-v1',
      source,
    );
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'succeeded',
      expect.any(Number),
      null,
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it.each([
    [null, identity, 'OUTLINE_REQUIRED'],
    [{ ...savedOutline, version: 2 }, identity, 'OUTLINE_VERSION_CHANGED'],
    [savedOutline, { ...identity, chapterNumber: 20 }, 'CHAPTER_NOT_FOUND'],
  ])(
    '无大纲、身份变化或章节不存在不调用模型 %#',
    async (outline, selected, code) => {
      const { service, repository, provider } = setup();
      repository.generationContext.mockResolvedValue({
        outline,
        previous: null,
      });
      await expect(service.generate(selected, request)).rejects.toMatchObject({
        code,
      });
      expect(repository.startRun).not.toHaveBeenCalled();
      expect(provider.generateChapter).not.toHaveBeenCalled();
    },
  );
  it('项目不存在时直接返回404，不调用模型', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockRejectedValue(
      new AppError('PROJECT_NOT_FOUND', '作品不存在', 404),
    );
    await expect(service.generate(identity, request)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
    expect(provider.generateChapter).not.toHaveBeenCalled();
  });
  it('客户端不能伪造人物、来源、大纲或前文正文', async () => {
    const { service, repository } = setup();
    await expect(
      service.generate(identity, {
        ...request,
        sourceProposalContent: {},
        sourceOutlineVersion: 99,
      }),
    ).rejects.toThrow();
    await expect(
      service.generate(
        { ...identity, chapterNumber: 2 },
        {
          ...request,
          continuity: { mode: 'previous_saved', text: '伪造前文' },
        },
      ),
    ).rejects.toThrow();
    expect(repository.generationContext).not.toHaveBeenCalled();
  });
  it('前章缺失不退化；手工背景允许明确继续', async () => {
    const { service, repository, provider } = setup();
    const selected = { ...identity, chapterNumber: 2 };
    await expect(
      service.generate(selected, {
        ...request,
        continuity: { mode: 'previous_saved' },
      }),
    ).rejects.toMatchObject({ code: 'PREVIOUS_CHAPTER_REQUIRED' });
    expect(provider.generateChapter).not.toHaveBeenCalled();
    await expect(
      service.generate(selected, {
        ...request,
        continuity: {
          mode: 'manual',
          text: '用户提供的前文背景，上一章尚未保存。',
        },
      }),
    ).resolves.toMatchObject({ source: { continuity: { mode: 'manual' } } });
    expect(repository.generationContext).toHaveBeenLastCalledWith(
      selected,
      false,
    );
  });
  it('请求previous_saved时服务端明确读取同身份前章并使用其快照', async () => {
    const { service, repository } = setup();
    const previous = makeSaved();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      previous,
    });
    const selected = { ...identity, chapterNumber: 2 };
    const result = await service.generate(selected, {
      ...request,
      continuity: { mode: 'previous_saved' },
    });
    expect(repository.generationContext).toHaveBeenCalledWith(selected, true);
    expect(result.source.continuity).toMatchObject({
      mode: 'previous_saved',
      previousTextId: previous.id,
      previousTextVersion: previous.version,
    });
  });
  it('Provider修改输入不会污染保存和返回的来源，生成期间大纲更新仍保留旧身份', async () => {
    const { service, repository } = setup(async (input) => {
      const content = mockChapter(input);
      input.sourceProposalContent.characters[0].name = '不应泄漏的修改';
      return content;
    });
    repository.status.mockResolvedValue({
      ...currentStatus,
      currentOutlineVersion: 2,
      outlineOutdated: true,
      isOutdated: true,
      canGenerate: false,
    });
    const result = await service.generate(identity, request);
    expect(result.source).toEqual(source);
    expect(result.status.outlineOutdated).toBe(true);
    expect(repository.startRun.mock.calls[0][3]).toEqual(source);
  });
  it.each([
    { title: '空', body: '' },
    { title: '短', body: '字'.repeat(199) },
    { title: '超长', body: '字'.repeat(12001) },
  ])('非法正文被记录失败，不保存 %#', async (output) => {
    const { service, repository } = setup(async () => output);
    await expect(service.generate(identity, request)).rejects.toMatchObject({
      code: 'AI_OUTPUT_INVALID',
    });
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'failed',
      expect.any(Number),
      'AI_OUTPUT_INVALID',
    );
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('截断错误记录failed，不能自动续写', async () => {
    const { service, repository, provider } = setup(async () => {
      throw new Error('AI_OUTPUT_TRUNCATED');
    });
    await expect(service.generate(identity, request)).rejects.toMatchObject({
      code: 'AI_OUTPUT_TRUNCATED',
      status: 502,
    });
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'failed',
      expect.any(Number),
      'AI_OUTPUT_TRUNCATED',
    );
    expect(provider.generateChapter).toHaveBeenCalledOnce();
  });
  it('超时取消信号传播且不保存正式正文', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { service, repository } = setup(
      (_input, abort) =>
        new Promise((_resolve, reject) => {
          signal = abort;
          abort.addEventListener(
            'abort',
            () => reject(new Error('cancelled')),
            { once: true },
          );
        }),
    );
    const assertion = expect(
      service.generate(identity, request),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(101);
    await assertion;
    expect(signal?.aborted).toBe(true);
    expect(repository.save).not.toHaveBeenCalled();
  });
  it('开始记录失败时不发模型请求，结束记录失败不返回成功', async () => {
    const first = setup();
    first.repository.startRun.mockRejectedValue(new Error('db'));
    await expect(
      first.service.generate(identity, request),
    ).rejects.toMatchObject({ code: 'GENERATION_RECORD_ERROR' });
    expect(first.provider.generateChapter).not.toHaveBeenCalled();
    const second = setup();
    second.repository.finishRun.mockRejectedValue(new Error('db'));
    await expect(
      second.service.generate(identity, request),
    ).rejects.toMatchObject({ code: 'GENERATION_RECORD_ERROR' });
  });
});
