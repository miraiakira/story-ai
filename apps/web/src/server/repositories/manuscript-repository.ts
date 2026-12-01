import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@storyforge/db/client';
import {
  projects,
  novelOutlines,
  storyProposals,
  novelChapterTexts,
} from '@storyforge/db/schema';
import { ProjectInputSchema } from '@storyforge/ai/schemas';
import {
  SavedOutlineSchema,
  type SavedOutline,
} from '@storyforge/ai/outline-schemas';
import {
  ManuscriptVersionOptionSchema,
  manuscriptVersionKey,
  type ManuscriptSelection,
  type ManuscriptVersionOption,
} from '@storyforge/ai/manuscript-schemas';
import { AppError } from '../services/errors';
import { assembleManuscript } from '../services/manuscript-assembly';
import { parseStoredChapter } from './chapter-source';
import {
  parseManuscriptReference,
  resolveManuscriptSource,
  type ManuscriptReference,
} from './manuscript-source';

type Reader = Pick<ReturnType<typeof getDb>, 'select'>;
const readOptions = {
  isolationLevel: 'repeatable read',
  readOnly: true,
} as const;
async function readCurrent(reader: Reader, projectId: string) {
  const [row] = await reader
    .select({
      id: projects.id,
      title: projects.title,
      outline: novelOutlines,
      proposalId: storyProposals.id,
      proposalVersion: storyProposals.version,
    })
    .from(projects)
    .leftJoin(novelOutlines, eq(novelOutlines.projectId, projects.id))
    .leftJoin(storyProposals, eq(storyProposals.projectId, projects.id))
    .where(eq(projects.id, projectId));
  if (!row) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
  const title = ProjectInputSchema.shape.title.safeParse(row.title);
  if (!title.success)
    throw new AppError('INTERNAL_ERROR', '作品标题数据损坏', 500);
  let outline: SavedOutline | null = null;
  if (row.outline) {
    const result = SavedOutlineSchema.safeParse({
      ...row.outline,
      createdAt: row.outline.createdAt.toISOString(),
      updatedAt: row.outline.updatedAt.toISOString(),
    });
    if (!result.success)
      throw new AppError(
        'INTERNAL_ERROR',
        '正式大纲数据损坏，无法读取整稿',
        500,
      );
    outline = result.data;
  }
  return {
    projectTitle: title.data,
    outline,
    proposalId: row.proposalId,
    proposalVersion: row.proposalVersion,
  };
}
export const manuscriptRepository = {
  async listVersions(projectId: string): Promise<ManuscriptVersionOption[]> {
    return getDb().transaction(async (tx) => {
      const current = await readCurrent(tx, projectId);
      // No content/body is selected for version options.
      const rows = await tx
        .select({
          id: novelChapterTexts.id,
          projectId: novelChapterTexts.projectId,
          sourceOutlineId: novelChapterTexts.sourceOutlineId,
          sourceOutlineVersion: novelChapterTexts.sourceOutlineVersion,
          chapterNumber: novelChapterTexts.chapterNumber,
          sourceProposalId: novelChapterTexts.sourceProposalId,
          sourceProposalVersion: novelChapterTexts.sourceProposalVersion,
          sourceSnapshot: novelChapterTexts.sourceSnapshot,
          version: novelChapterTexts.version,
        })
        .from(novelChapterTexts)
        .where(eq(novelChapterTexts.projectId, projectId));
      const groups = new Map<
        string,
        { selection: ManuscriptSelection; references: ManuscriptReference[] }
      >();
      for (const raw of rows) {
        const reference = parseManuscriptReference(raw);
        if (reference.projectId !== projectId)
          throw new AppError('INTERNAL_ERROR', '版本列表包含其他项目来源', 500);
        const selection = {
          projectId,
          outlineId: reference.sourceOutlineId,
          outlineVersion: reference.sourceOutlineVersion,
        };
        const key = manuscriptVersionKey(selection);
        if (!groups.has(key)) groups.set(key, { selection, references: [] });
        groups.get(key)!.references.push(reference);
      }
      if (current.outline) {
        const selection = {
          projectId,
          outlineId: current.outline.id,
          outlineVersion: current.outline.version,
        };
        const key = manuscriptVersionKey(selection);
        if (!groups.has(key)) groups.set(key, { selection, references: [] });
      }
      const options = [...groups.values()]
        .map(({ selection, references }) => {
          const source = resolveManuscriptSource(
            selection,
            current.outline,
            references,
          );
          return {
            outlineId: selection.outlineId,
            outlineVersion: selection.outlineVersion,
            isCurrent:
              current.outline !== null &&
              current.outline.id === selection.outlineId &&
              current.outline.version === selection.outlineVersion,
            title: source.content.title,
            totalChapters: source.content.chapters.length,
            savedChapters: references.length,
          };
        })
        .sort(
          (a, b) =>
            Number(b.isCurrent) - Number(a.isCurrent) ||
            b.outlineVersion - a.outlineVersion ||
            a.outlineId.localeCompare(b.outlineId),
        );
      const parsed = z.array(ManuscriptVersionOptionSchema).safeParse(options);
      if (!parsed.success)
        throw new AppError('INTERNAL_ERROR', '整稿版本选项数据异常', 500);
      return parsed.data;
    }, readOptions);
  },
  async readSnapshot(selection: ManuscriptSelection) {
    return getDb().transaction(async (tx) => {
      const current = await readCurrent(tx, selection.projectId);
      const rows = await tx
        .select()
        .from(novelChapterTexts)
        .where(
          and(
            eq(novelChapterTexts.projectId, selection.projectId),
            eq(novelChapterTexts.sourceOutlineId, selection.outlineId),
            eq(
              novelChapterTexts.sourceOutlineVersion,
              selection.outlineVersion,
            ),
          ),
        )
        .orderBy(novelChapterTexts.chapterNumber);
      const texts = rows.map((row) =>
        parseStoredChapter({
          ...row,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        }),
      );
      // A read-time label, not a promise about exact database commit time.
      const readAt = new Date().toISOString();
      return assembleManuscript({
        selection,
        projectTitle: current.projectTitle,
        currentOutline: current.outline,
        currentProposalId: current.proposalId,
        currentProposalVersion: current.proposalVersion,
        texts,
        readAt,
      });
    }, readOptions);
  },
};
