import { z } from 'zod';
import {
  ChapterContentSchema,
  ChapterIdentitySchema,
  ChapterPathSchema,
} from './chapter-schemas';

export const ManuscriptSelectionSchema = ChapterIdentitySchema.omit({
  chapterNumber: true,
});
export const ManuscriptPathSchema = ChapterPathSchema.omit({
  chapterNumber: true,
});
export const ManuscriptVersionOptionSchema = z
  .strictObject({
    outlineId: z.uuid(),
    outlineVersion: ChapterIdentitySchema.shape.outlineVersion,
    isCurrent: z.boolean(),
    title: ChapterContentSchema.shape.title,
    totalChapters: z.number().int().min(3).max(20),
    savedChapters: z.number().int().min(0).max(20),
  })
  .refine((option) => option.savedChapters <= option.totalChapters, {
    path: ['savedChapters'],
    message: '已保存章数不能超过计划章数',
  });
export const ManuscriptChapterSchema = z.strictObject({
  chapterNumber: ChapterIdentitySchema.shape.chapterNumber,
  outlineTitle: ChapterContentSchema.shape.title,
  text: z
    .strictObject({
      id: z.uuid(),
      version: z.number().int().positive(),
      title: ChapterContentSchema.shape.title,
      body: ChapterContentSchema.shape.body,
      updatedAt: z.iso.datetime({ offset: true }),
      proposalOutdated: z.boolean(),
      continuityOutdated: z.boolean(),
    })
    .nullable(),
});
export const ManuscriptSnapshotSchema = z
  .strictObject({
    selection: ManuscriptSelectionSchema,
    projectTitle: ChapterContentSchema.shape.title,
    manuscriptTitle: ChapterContentSchema.shape.title,
    readAt: z.iso.datetime({ offset: true }),
    currentOutlineId: z.uuid().nullable(),
    currentOutlineVersion: z.number().int().positive().nullable(),
    outlineOutdated: z.boolean(),
    totalChapters: z.number().int().min(3).max(20),
    savedChapters: z.number().int().min(0).max(20),
    missingChapterNumbers: z
      .array(ChapterIdentitySchema.shape.chapterNumber)
      .max(20),
    isComplete: z.boolean(),
    totalBodyCharacters: z.number().int().min(0).max(240000),
    chapters: z.array(ManuscriptChapterSchema).min(3).max(20),
    proposalOutdatedChapterNumbers: z
      .array(ChapterIdentitySchema.shape.chapterNumber)
      .max(20),
    continuityOutdatedChapterNumbers: z
      .array(ChapterIdentitySchema.shape.chapterNumber)
      .max(20),
    exportFilename: z.string().min(1).max(200).endsWith('.txt'),
    exportText: z.string().min(1).max(300000),
  })
  .superRefine((snapshot, context) => {
    const missing = snapshot.chapters
      .filter((chapter) => chapter.text === null)
      .map((chapter) => chapter.chapterNumber);
    const proposal = snapshot.chapters
      .filter((chapter) => chapter.text?.proposalOutdated)
      .map((chapter) => chapter.chapterNumber);
    const continuity = snapshot.chapters
      .filter((chapter) => chapter.text?.continuityOutdated)
      .map((chapter) => chapter.chapterNumber);
    const saved = snapshot.chapters.length - missing.length;
    const characters = snapshot.chapters.reduce(
      (total, chapter) => total + (chapter.text?.body.length ?? 0),
      0,
    );
    const same = (a: number[], b: number[]) =>
      a.length === b.length && a.every((number, index) => number === b[index]);
    if (
      snapshot.chapters.length !== snapshot.totalChapters ||
      snapshot.chapters.some(
        (chapter, index) => chapter.chapterNumber !== index + 1,
      )
    )
      context.addIssue({
        code: 'custom',
        path: ['chapters'],
        message: '整稿章节必须与计划一致并从1连续排列',
      });
    if (
      saved !== snapshot.savedChapters ||
      snapshot.isComplete !== (missing.length === 0) ||
      characters !== snapshot.totalBodyCharacters ||
      !same(missing, snapshot.missingChapterNumbers) ||
      !same(proposal, snapshot.proposalOutdatedChapterNumbers) ||
      !same(continuity, snapshot.continuityOutdatedChapterNumbers)
    )
      context.addIssue({
        code: 'custom',
        path: ['savedChapters'],
        message: '整稿统计必须与实际章节一致',
      });
    const old =
      snapshot.currentOutlineId !== snapshot.selection.outlineId ||
      snapshot.currentOutlineVersion !== snapshot.selection.outlineVersion;
    if (snapshot.outlineOutdated !== old)
      context.addIssue({
        code: 'custom',
        path: ['outlineOutdated'],
        message: '整稿来源状态与所选版本不一致',
      });
  });
export type ManuscriptSelection = z.infer<typeof ManuscriptSelectionSchema>;
export type ManuscriptVersionOption = z.infer<
  typeof ManuscriptVersionOptionSchema
>;
export type ManuscriptChapter = z.infer<typeof ManuscriptChapterSchema>;
export type ManuscriptSnapshot = z.infer<typeof ManuscriptSnapshotSchema>;
export const manuscriptVersionKey = (
  selection: Pick<ManuscriptSelection, 'outlineId' | 'outlineVersion'>,
) => `${selection.outlineId}:${selection.outlineVersion}`;
export const hasManuscriptWarnings = (snapshot: ManuscriptSnapshot) =>
  snapshot.outlineOutdated ||
  snapshot.proposalOutdatedChapterNumbers.length > 0 ||
  snapshot.continuityOutdatedChapterNumbers.length > 0;
export function canDownloadManuscript(
  snapshot: ManuscriptSnapshot | null,
  confirmedPartial: boolean,
  confirmedWarnings: boolean,
) {
  return (
    snapshot !== null &&
    snapshot.savedChapters > 0 &&
    (snapshot.isComplete || confirmedPartial) &&
    (!hasManuscriptWarnings(snapshot) || confirmedWarnings)
  );
}
