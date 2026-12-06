import { describe, expect, it } from 'vitest';
import {
  chapterSource,
  sourceFromChapterRun,
  parseStoredChapter,
} from '../apps/web/src/server/repositories/chapter-source';
import {
  ChapterGenerationRequestSchema,
  deriveChapterStatus,
} from '../packages/ai/src/chapter-schemas';
import {
  identity,
  request,
  source,
  makeSource,
  makeSaved,
  savedOutline,
  currentStatus,
  savedText,
  projectId,
} from './chapter-fixtures';
describe('正文可信来源和连续性', () => {
  it('规范化写作约束并写入章节来源，空约束沿用旧来源格式', () => {
    const input = ChapterGenerationRequestSchema.parse({
      ...request,
      writingConstraints: {
        requiredEvents: ' 核对实测数据 ',
        continuityFacts: ' ',
        endingBeat: '发现旧签名',
      },
    });
    const snapshot = chapterSource(identity, savedOutline, input, null);
    expect(snapshot.generationInput.writingConstraints).toEqual({
      requiredEvents: '核对实测数据',
      endingBeat: '发现旧签名',
    });
    const empty = ChapterGenerationRequestSchema.parse({
      ...request,
      writingConstraints: { continuityFacts: '  ' },
    });
    expect(chapterSource(identity, savedOutline, empty, null)).toEqual(source);
    expect(
      ChapterGenerationRequestSchema.safeParse({
        ...request,
        writingConstraints: { endingBeat: '字'.repeat(301) },
      }).success,
    ).toBe(false);
  });
  it('第一章none合法，继承旧大纲的提案内容而不读取最新Brief', () => {
    const selected = chapterSource(identity, savedOutline, request, null);
    expect(selected.sourceProposalContent).toEqual(
      savedOutline.sourceProposalContent,
    );
    expect(selected).not.toHaveProperty('brief');
    expect(selected.continuity).toEqual({ mode: 'none' });
  });
  it('后续章none以及第一章previous_saved均不合法', () => {
    expect(() =>
      chapterSource(
        { ...identity, chapterNumber: 2 },
        savedOutline,
        request,
        null,
      ),
    ).toThrow();
    expect(() =>
      chapterSource(
        identity,
        savedOutline,
        { ...request, continuity: { mode: 'previous_saved' } },
        null,
      ),
    ).toThrow();
  });
  it('上一章缺失或来自其他大纲版本时不退化为无前文', () => {
    const next = { ...identity, chapterNumber: 2 };
    const input = {
      ...request,
      continuity: { mode: 'previous_saved' as const },
    };
    expect(() => chapterSource(next, savedOutline, input, null)).toThrow();
    const previous = makeSaved();
    previous.sourceSnapshot.sourceOutlineVersion = 2;
    expect(() => chapterSource(next, savedOutline, input, previous)).toThrow();
  });
  it('保存完整前章快照，保留正文ID和作者编辑版本', () => {
    const previous = makeSaved();
    previous.content.body = '前'.repeat(8000) + '尾'.repeat(4000);
    previous.version = 3;
    const result = chapterSource(
      { ...identity, chapterNumber: 2 },
      savedOutline,
      { ...request, continuity: { mode: 'previous_saved' } },
      previous,
    );
    expect(result.continuity).toEqual({
      mode: 'previous_saved',
      previousChapterNumber: 1,
      previousTextId: previous.id,
      previousTextVersion: 3,
      excerpt: previous.content.body,
      truncated: false,
    });
  });
  it('历史的4000字符节选仍可读取', () => {
    const previous = makeSaved();
    const snapshot = makeSource(2, {
      mode: 'previous_saved',
      previousChapterNumber: 1,
      previousTextId: previous.id,
      previousTextVersion: previous.version,
      excerpt: '尾'.repeat(4000),
      truncated: true,
    });
    expect(snapshot.continuity).toMatchObject({ truncated: true });
  });
  it('手工背景允许后续章，保留明确模式而不伪装正文', () => {
    const manual = {
      mode: 'manual' as const,
      text: '这是用户亲自输入的前文背景与人物状态。',
    };
    expect(
      chapterSource(
        { ...identity, chapterNumber: 2 },
        savedOutline,
        { ...request, continuity: manual },
        null,
      ).continuity,
    ).toEqual(manual);
  });
  it.each([
    null,
    {
      projectId: 'aef2ec27-884f-4c3e-9059-81f77e889168',
      kind: 'novel_chapter',
      status: 'succeeded',
      inputSnapshot: source,
    },
    {
      projectId,
      kind: 'novel_outline',
      status: 'succeeded',
      inputSnapshot: source,
    },
    {
      projectId,
      kind: 'novel_chapter',
      status: 'failed',
      inputSnapshot: source,
    },
    {
      projectId,
      kind: 'novel_chapter',
      status: 'running',
      inputSnapshot: source,
    },
  ])('拒绝跨项目、错误类型、缺失或未成功记录 %#', (run) => {
    expect(() => sourceFromChapterRun(identity, run)).toThrow();
  });
  it('旧候选只属于旧版本完整身份，不能保存到新版本同号章节', () => {
    const run = {
      projectId,
      kind: 'novel_chapter',
      status: 'succeeded',
      inputSnapshot: source,
    };
    expect(sourceFromChapterRun(identity, run)).toEqual(source);
    expect(() =>
      sourceFromChapterRun({ ...identity, outlineVersion: 2 }, run),
    ).toThrow();
    expect(() =>
      sourceFromChapterRun({ ...identity, chapterNumber: 2 }, run),
    ).toThrow();
  });
  it('存储损坏返回500，不当作用户400或空正文', () => {
    try {
      parseStoredChapter({ ...savedText, sourceSnapshot: {} });
      throw new Error('should fail');
    } catch (error) {
      expect(error).toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
    }
    expect(() =>
      sourceFromChapterRun(identity, {
        projectId,
        kind: 'novel_chapter',
        status: 'succeeded',
        inputSnapshot: null,
      }),
    ).toThrow();
  });
  it('分别比较大纲、提案和前章ID/版本，更新不修改旧快照', () => {
    const previous = makeSaved();
    const linked = makeSource(2, {
      mode: 'previous_saved',
      previousChapterNumber: 1,
      previousTextId: previous.id,
      previousTextVersion: 1,
      excerpt: previous.content.body,
      truncated: false,
    });
    const result = deriveChapterStatus(
      { ...identity, chapterNumber: 2 },
      linked,
      {
        ...currentStatus,
        currentOutlineVersion: 2,
        currentProposalVersion: 2,
        currentPreviousTextId: previous.id,
        currentPreviousTextVersion: 2,
        canGenerate: false,
      },
    );
    expect(result).toMatchObject({
      outlineOutdated: true,
      proposalOutdated: true,
      continuityOutdated: true,
      isOutdated: true,
      canGenerate: false,
    });
    expect(linked.sourceOutlineVersion).toBe(1);
    expect(linked.continuity).toMatchObject({ previousTextVersion: 1 });
    expect(
      deriveChapterStatus(identity, source, {
        ...currentStatus,
        currentProposalId: null,
      }),
    ).toMatchObject({ proposalOutdated: true });
  });
});
