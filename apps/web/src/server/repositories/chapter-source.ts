import {
  ChapterSourceSchema,
  SavedChapterTextSchema,
  chapterKey,
  identityFromSource,
  type ChapterSource,
  type ChapterIdentity,
  type ChapterParameters,
  type ChapterGenerationRequest,
  type SavedChapterText,
} from '@storyforge/ai/chapter-schemas';
import type { SavedOutline } from '@storyforge/ai/outline-schemas';
import { AppError } from '../services/errors';
export function parseStoredChapter(raw: unknown): SavedChapterText {
  const parsed = SavedChapterTextSchema.safeParse(raw);
  if (!parsed.success)
    throw new AppError(
      'INTERNAL_ERROR',
      '已保存正文或来源快照损坏，请检查数据库',
      500,
    );
  return parsed.data;
}
export function parseStoredChapterSource(raw: unknown): ChapterSource {
  const parsed = ChapterSourceSchema.safeParse(raw);
  if (!parsed.success)
    throw new AppError('INTERNAL_ERROR', '正文来源快照损坏，请检查数据库', 500);
  return parsed.data;
}
export function sourceFromChapterRun(
  identity: ChapterIdentity,
  run:
    | {
        projectId: string;
        kind: string;
        status: string;
        inputSnapshot: unknown;
      }
    | null
    | undefined,
): ChapterSource {
  if (
    !run ||
    run.projectId !== identity.projectId ||
    run.kind !== 'novel_chapter' ||
    run.status !== 'succeeded'
  )
    throw new AppError(
      'CHAPTER_SOURCE_INVALID',
      '请选择当前章节所属项目的成功正文生成记录',
      400,
    );
  if (
    run.inputSnapshot &&
    typeof run.inputSnapshot === 'object' &&
    'mode' in run.inputSnapshot &&
    run.inputSnapshot.mode === 'continuation'
  )
    throw new AppError(
      'CHAPTER_SOURCE_INVALID',
      '续写片段不能作为整章候选',
      400,
    );
  const source = parseStoredChapterSource(run.inputSnapshot);
  if (chapterKey(identityFromSource(source)) !== chapterKey(identity))
    throw new AppError(
      'CHAPTER_SOURCE_INVALID',
      '生成记录与所选章节完整身份不匹配',
      400,
    );
  return source;
}
export function chapterSource(
  identity: ChapterIdentity,
  outline: SavedOutline | null,
  request: ChapterParameters & {
    continuity:
      ChapterGenerationRequest['continuity'] | { mode: 'outline_only' };
  },
  previous: SavedChapterText | null,
): ChapterSource {
  if (!outline)
    throw new AppError('OUTLINE_REQUIRED', '请先保存正式小说大纲', 409);
  if (
    outline.projectId !== identity.projectId ||
    outline.id !== identity.outlineId ||
    outline.version !== identity.outlineVersion
  )
    throw new AppError(
      'OUTLINE_VERSION_CHANGED',
      '正式大纲版本已变化，请重新加载并选择当前章节',
      409,
    );
  if (
    !outline.content.chapters.some(
      (chapter) => chapter.chapterNumber === identity.chapterNumber,
    )
  )
    throw new AppError('CHAPTER_NOT_FOUND', '当前大纲中没有所选章节', 404);
  let continuity: ChapterSource['continuity'];
  if (request.continuity.mode === 'none') {
    if (identity.chapterNumber !== 1)
      throw new AppError(
        'VALIDATION_ERROR',
        '仅第一章可以不提供前文，请选择上一章正文或手工背景',
        400,
      );
    continuity = { mode: 'none' };
  } else if (request.continuity.mode === 'outline_only')
    continuity = { mode: 'outline_only' };
  else if (request.continuity.mode === 'manual')
    continuity = { mode: 'manual', text: request.continuity.text };
  else {
    if (identity.chapterNumber === 1)
      throw new AppError(
        'VALIDATION_ERROR',
        '第一章没有上一章，请选择无前文或手工背景',
        400,
      );
    const expectedPrevious = {
      ...identity,
      chapterNumber: identity.chapterNumber - 1,
    };
    if (
      !previous ||
      chapterKey(identityFromSource(previous.sourceSnapshot)) !==
        chapterKey(expectedPrevious)
    )
      throw new AppError(
        'PREVIOUS_CHAPTER_REQUIRED',
        '请先保存同一大纲版本的上一章正文，或明确切换为手工背景',
        409,
      );
    continuity = {
      mode: 'previous_saved',
      previousChapterNumber: identity.chapterNumber - 1,
      previousTextId: previous.id,
      previousTextVersion: previous.version,
      excerpt: previous.content.body,
      truncated: false,
    };
  }
  return ChapterSourceSchema.parse({
    schemaVersion: 1,
    projectId: identity.projectId,
    sourceOutlineId: outline.id,
    sourceOutlineVersion: outline.version,
    chapterNumber: identity.chapterNumber,
    sourceOutlineContent: outline.content,
    sourceOutlineGenerationInput: outline.generationInput,
    sourceProposalId: outline.sourceProposalId,
    sourceProposalVersion: outline.sourceProposalVersion,
    sourceProposalContent: outline.sourceProposalContent,
    generationInput: {
      targetCharacters: request.targetCharacters,
      additionalRequirements: request.additionalRequirements,
      ...(request.writingConstraints && {
        writingConstraints: request.writingConstraints,
      }),
    },
    continuity,
  });
}
