import { z } from 'zod';
import {
  ChapterSourceSchema,
  ChapterIdentitySchema,
} from '@storyforge/ai/chapter-schemas';
import {
  SavedOutlineSchema,
  type SavedOutline,
} from '@storyforge/ai/outline-schemas';
import type { ManuscriptSelection } from '@storyforge/ai/manuscript-schemas';
import { AppError } from '../services/errors';

const ReferenceSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  sourceOutlineId: z.uuid(),
  sourceOutlineVersion: ChapterIdentitySchema.shape.outlineVersion,
  chapterNumber: ChapterIdentitySchema.shape.chapterNumber,
  sourceProposalId: z.uuid(),
  sourceProposalVersion: z.number().int().positive(),
  sourceSnapshot: ChapterSourceSchema,
  version: z.number().int().positive(),
});
export type ManuscriptReference = z.infer<typeof ReferenceSchema>;
export function parseManuscriptReference(raw: unknown): ManuscriptReference {
  const result = ReferenceSchema.safeParse(raw);
  if (!result.success)
    throw new AppError('INTERNAL_ERROR', '整稿章节来源或身份数据损坏', 500);
  const reference = result.data;
  for (const field of [
    'projectId',
    'sourceOutlineId',
    'sourceOutlineVersion',
    'chapterNumber',
    'sourceProposalId',
    'sourceProposalVersion',
  ] as const) {
    if (reference[field] !== reference.sourceSnapshot[field])
      throw new AppError(
        'INTERNAL_ERROR',
        '整稿章节列身份与来源快照不一致',
        500,
      );
  }
  return reference;
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, child]) => [key, canonical(child)]),
    );
  return value;
}
type ManuscriptSource = Pick<
  SavedOutline,
  | 'content'
  | 'generationInput'
  | 'sourceProposalId'
  | 'sourceProposalVersion'
  | 'sourceProposalContent'
>;
const comparable = (source: ManuscriptSource) =>
  JSON.stringify(canonical(source));
export function resolveManuscriptSource(
  selection: ManuscriptSelection,
  currentOutline: SavedOutline | null,
  references: ManuscriptReference[],
): ManuscriptSource {
  const numbers = new Set<number>();
  for (const reference of references) {
    if (
      reference.projectId !== selection.projectId ||
      reference.sourceOutlineId !== selection.outlineId ||
      reference.sourceOutlineVersion !== selection.outlineVersion ||
      numbers.has(reference.chapterNumber)
    )
      throw new AppError(
        'INTERNAL_ERROR',
        '整稿查询包含不属于所选版本或重复的章节',
        500,
      );
    numbers.add(reference.chapterNumber);
  }
  let baseline: ManuscriptSource | null = null;
  if (
    currentOutline &&
    currentOutline.id === selection.outlineId &&
    currentOutline.version === selection.outlineVersion
  ) {
    const parsed = SavedOutlineSchema.safeParse(currentOutline);
    if (!parsed.success || parsed.data.projectId !== selection.projectId)
      throw new AppError('INTERNAL_ERROR', '当前正式大纲数据损坏', 500);
    const value = parsed.data;
    baseline = {
      content: value.content,
      generationInput: value.generationInput,
      sourceProposalId: value.sourceProposalId,
      sourceProposalVersion: value.sourceProposalVersion,
      sourceProposalContent: value.sourceProposalContent,
    };
  }
  for (const reference of references) {
    const source = reference.sourceSnapshot;
    const recovered: ManuscriptSource = {
      content: source.sourceOutlineContent,
      generationInput: source.sourceOutlineGenerationInput,
      sourceProposalId: source.sourceProposalId,
      sourceProposalVersion: source.sourceProposalVersion,
      sourceProposalContent: source.sourceProposalContent,
    };
    if (baseline && comparable(baseline) !== comparable(recovered))
      throw new AppError(
        'MANUSCRIPT_SOURCE_INCONSISTENT',
        '同一来源版本的章节大纲或提案快照互相矛盾，无法汇总',
        500,
      );
    baseline ??= recovered;
  }
  if (!baseline)
    throw new AppError(
      'MANUSCRIPT_VERSION_NOT_FOUND',
      '该版本不是当前大纲，且没有可恢复的已保存正文',
      404,
    );
  return baseline;
}
