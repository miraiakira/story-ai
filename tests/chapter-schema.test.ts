import { describe, expect, it } from 'vitest';
import {
  ChapterContentSchema,
  GeneratedChapterContentSchema,
  ChapterGenerationRequestSchema,
  ChapterSourceSchema,
  ChapterPathSchema,
  SavedChapterTextSchema,
  ChapterCandidateSchema,
} from '../packages/ai/src/chapter-schemas';
import { mockChapter } from '../packages/ai/src/mock-chapter';
import {
  content,
  source,
  savedText,
  identity,
  request,
  currentStatus,
  runId,
} from './chapter-fixtures';
describe('正文 Schema 与身份', () => {
  it('候选的路径身份和来源身份必须一致，不能采用到新版本同号章', () => {
    const candidate = {
      identity,
      source,
      content,
      generationRunId: runId,
      provider: 'mock',
      model: 'mock-chapter-v1',
      status: currentStatus,
    };
    expect(ChapterCandidateSchema.safeParse(candidate).success).toBe(true);
    expect(
      ChapterCandidateSchema.safeParse({
        ...candidate,
        identity: { ...identity, outlineVersion: 2 },
      }).success,
    ).toBe(false);
  });
  it('人工保存保留首段缩进和空行，并统一换行符', () => {
    const normalized = ChapterContentSchema.parse({
      title: ' 标题 ',
      body: '　　第一段\r\n\r第二段 \r\n',
    });
    expect(normalized).toEqual({
      title: '标题',
      body: '　　第一段\n\n第二段 \n',
    });
    expect(GeneratedChapterContentSchema.safeParse(normalized).success).toBe(
      false,
    );
    expect(
      ChapterContentSchema.safeParse({ title: '标题', body: '字' }).success,
    ).toBe(true);
  });
  it.each([
    { title: '', body: '正文' },
    { title: '字'.repeat(101), body: '正文' },
    { title: '标题', body: '　 \r\n\t' },
    { title: '标题', body: '字'.repeat(12001) },
  ])('拒绝空白、超长或非法内容 %#', (input) => {
    expect(ChapterContentSchema.safeParse(input).success).toBe(false);
  });
  it.each(['', '0', '01', '-1', '1.5', '1e2', ' 1', '2147483647'])(
    '版本路径拒绝歧义值 %s',
    (outlineVersion) => {
      expect(
        ChapterPathSchema.safeParse({
          ...identity,
          outlineVersion,
          chapterNumber: '1',
        }).success,
      ).toBe(false);
    },
  );
  it('有效路径只接受明确十进制身份，不接受客户端来源快照', () => {
    expect(
      ChapterPathSchema.parse({
        ...identity,
        outlineVersion: '1',
        chapterNumber: '1',
      }),
    ).toEqual(identity);
    expect(
      ChapterGenerationRequestSchema.safeParse({
        ...request,
        sourceProposalContent: source.sourceProposalContent,
      }).success,
    ).toBe(false);
    expect(
      ChapterGenerationRequestSchema.safeParse({
        ...request,
        continuity: { mode: 'manual', text: '太短' },
      }).success,
    ).toBe(false);
  });
  it('快照章节必须存在，章数匹配，列身份必须与快照一致', () => {
    expect(
      ChapterSourceSchema.safeParse({ ...source, generationInput: {} }).success,
    ).toBe(false);
    expect(
      ChapterSourceSchema.safeParse({ ...source, chapterNumber: 20 }).success,
    ).toBe(false);
    expect(
      ChapterSourceSchema.safeParse({
        ...source,
        sourceOutlineGenerationInput: {
          ...source.sourceOutlineGenerationInput,
          chapterCount: 3,
        },
      }).success,
    ).toBe(false);
    expect(
      SavedChapterTextSchema.safeParse({
        ...savedText,
        sourceOutlineVersion: 2,
      }).success,
    ).toBe(false);
  });
  it('Mock 是可重复的多段叙事，使用人物与章节事件，并非摘要本身', () => {
    expect(mockChapter(source)).toEqual(content);
    expect(GeneratedChapterContentSchema.safeParse(content).success).toBe(true);
    expect(content.body).toContain(
      source.sourceProposalContent.characters[0].name,
    );
    expect(content.body).toContain('“');
    expect(content.body).toContain('\n\n');
    expect(content.body).not.toBe(
      source.sourceOutlineContent.chapters[0].summary,
    );
  });
});
