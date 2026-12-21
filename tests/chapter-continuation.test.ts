import { describe, expect, it, vi } from 'vitest';
import { ChapterContinuationService } from '../apps/web/src/server/services/chapter-continuation-service';
import { sourceFromChapterRun } from '../apps/web/src/server/repositories/chapter-source';
import {
  identity,
  runId,
  savedOutline,
  savedText,
  source,
} from './chapter-fixtures';

const draft = {
  title: '测试章',
  before: '　　她按住门把。',
  after: '\n\n门外没有声音。',
};

function setup() {
  const repository = {
    generationContext: vi
      .fn()
      .mockResolvedValue({ outline: savedOutline, previous: savedText }),
    startRun: vi.fn().mockResolvedValue(runId),
    finishRun: vi.fn().mockResolvedValue(undefined),
  };
  const provider = {
    name: 'mock',
    model: 'inline',
    continueChapter: vi.fn().mockResolvedValue({ text: '\n\n她慢慢松手。' }),
  };
  return {
    repository,
    provider,
    service: new ChapterContinuationService(repository, provider, 2000),
  };
}

describe('正文编辑区续写', () => {
  it('使用光标两侧的未保存原稿生成片段，记录中只保存可信来源', async () => {
    const { service, repository, provider } = setup();
    const selected = { ...identity, chapterNumber: 2 };
    await expect(service.generate(selected, draft)).resolves.toEqual({
      text: '\n\n她慢慢松手。',
      provider: 'mock',
    });
    const recordedSource = repository.startRun.mock.calls[0][3];
    expect(recordedSource).toMatchObject({
      chapterNumber: 2,
      continuity: { mode: 'previous_saved', previousTextId: savedText.id },
    });
    expect(repository.startRun).toHaveBeenCalledWith(
      selected,
      'mock',
      'inline',
      recordedSource,
      'continuation',
    );
    expect(JSON.stringify(recordedSource)).not.toContain(draft.before.trim());
    expect(provider.continueChapter).toHaveBeenCalledWith(
      recordedSource,
      expect.objectContaining(draft),
      expect.any(AbortSignal),
    );
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'succeeded',
      expect.any(Number),
      null,
    );
  });

  it('没有前章时可以从大纲起笔，过期的大纲不会调用模型', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      previous: null,
    });
    await service.generate(
      { ...identity, chapterNumber: 2 },
      { ...draft, before: '', after: '' },
    );
    expect(provider.continueChapter.mock.calls[0][0]).toMatchObject({
      continuity: { mode: 'outline_only' },
    });
    await expect(
      service.generate({ ...identity, outlineVersion: 2 }, draft),
    ).rejects.toMatchObject({ code: 'OUTLINE_VERSION_CHANGED' });
    expect(provider.continueChapter).toHaveBeenCalledOnce();
  });

  it('取消请求会中止模型并结束生成记录', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      previous: null,
    });
    const controller = new AbortController();
    provider.continueChapter.mockImplementation(async (...args: unknown[]) => {
      const signal = args[2] as AbortSignal;
      controller.abort();
      expect(signal.aborted).toBe(true);
      return { text: '过期的结果' };
    });
    await expect(
      service.generate(identity, draft, controller.signal),
    ).rejects.toMatchObject({ code: 'GENERATION_CANCELLED' });
    expect(repository.finishRun).toHaveBeenCalledWith(
      runId,
      'failed',
      expect.any(Number),
      'GENERATION_CANCELLED',
    );
  });

  it('拒绝无正文的模型输出和把续写记录当成整章候选', async () => {
    const { service, repository, provider } = setup();
    repository.generationContext.mockResolvedValue({
      outline: savedOutline,
      previous: null,
    });
    provider.continueChapter.mockResolvedValue({ text: '\n　' });
    await expect(service.generate(identity, draft)).rejects.toMatchObject({
      code: 'AI_OUTPUT_INVALID',
    });
    expect(() =>
      sourceFromChapterRun(identity, {
        projectId: identity.projectId,
        status: 'succeeded',
        kind: 'novel_chapter',
        inputSnapshot: { mode: 'continuation', source },
      }),
    ).toThrow(expect.objectContaining({ code: 'CHAPTER_SOURCE_INVALID' }));
  });
});
