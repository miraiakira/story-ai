import { describe, expect, it } from 'vitest';
import {
  NovelOutlineSchema,
  OutlineGenerationInputSchema,
  generatedOutlineForChapterCount,
  outlineForChapterCount,
  SaveOutlineSchema,
} from '../packages/ai/src/outline-schemas';
import { mockOutline } from '../packages/ai/src/mock-outline';
import { outline, source, parameters } from './outline-fixtures';
describe('小说大纲统一 Schema', () => {
  it('Mock 合法、可重复，结合正式提案并精确满足请求章数', () => {
    expect(NovelOutlineSchema.parse(outline)).toEqual(outline);
    expect(mockOutline(source)).toEqual(outline);
    expect(outline.chapters).toHaveLength(parameters.chapterCount);
    expect(outline.synopsis).toContain(source.sourceProposalContent.logline);
  });
  it('拒绝非连续或非1开始的编号', () => {
    expect(
      NovelOutlineSchema.safeParse({
        ...outline,
        chapters: outline.chapters.map((chapter, index) => ({
          ...chapter,
          chapterNumber: index + 2,
        })),
      }).success,
    ).toBe(false);
  });
  it('拒绝空字段和超过限制的章节数', () => {
    expect(
      NovelOutlineSchema.safeParse({ ...outline, synopsis: '  ' }).success,
    ).toBe(false);
    expect(
      NovelOutlineSchema.safeParse({
        ...outline,
        chapters: outline.chapters.slice(0, 2),
      }).success,
    ).toBe(false);
    expect(
      OutlineGenerationInputSchema.safeParse({ chapterCount: 21 }).success,
    ).toBe(false);
  });
  it('生成结果必须与请求章数一致', () => {
    expect(outlineForChapterCount(6).safeParse(outline).success).toBe(false);
  });
  it('旧大纲无需写作计划即可保存，新生成的每章必须规划事件和衔接', () => {
    const legacy = {
      ...outline,
      chapters: outline.chapters.map((chapter) => ({
        chapterNumber: chapter.chapterNumber,
        title: chapter.title,
        summary: chapter.summary,
        conflict: chapter.conflict,
        endingHook: chapter.endingHook,
      })),
    };
    expect(NovelOutlineSchema.parse(legacy)).toEqual(legacy);
    const generated = generatedOutlineForChapterCount(parameters.chapterCount);
    expect(generated.safeParse(legacy).success).toBe(false);
    expect(generated.parse(outline)).toEqual(outline);

    const incomplete = structuredClone(outline);
    incomplete.chapters[1].continuityFacts = '  ';
    expect(generated.safeParse(incomplete).success).toBe(false);
  });
  it('生成输入不接受客户端提案快照，首次保存不允许沿用不存在的来源', () => {
    expect(
      OutlineGenerationInputSchema.safeParse({
        ...parameters,
        sourceProposalContent: {},
      }).success,
    ).toBe(false);
    expect(
      SaveOutlineSchema.safeParse({
        content: outline,
        expectedVersion: null,
        source: { mode: 'existing' },
      }).success,
    ).toBe(false);
  });
});
