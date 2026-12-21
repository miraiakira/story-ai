import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb } from '@storyforge/db/client';
import {
  projects,
  novelOutlines,
  storyProposals,
  novelChapterTexts,
  generationRuns,
} from '@storyforge/db/schema';
import {
  SavedOutlineSchema,
  type SavedOutline,
} from '@storyforge/ai/outline-schemas';
import {
  ChapterSourceSchema,
  ChapterContentSchema,
  ChapterListSchema,
  ChapterTextStateSchema,
  SaveChapterTextSchema,
  chapterKey,
  identityFromSource,
  deriveChapterStatus,
  type ChapterIdentity,
  type ChapterSource,
  type ChapterSummary,
  type SavedChapterText,
  type SaveChapterText,
} from '@storyforge/ai/chapter-schemas';
import { AppError } from '../services/errors';
import {
  chapterSource,
  parseStoredChapter,
  parseStoredChapterSource,
  sourceFromChapterRun,
} from './chapter-source';

type Reader = Pick<ReturnType<typeof getDb>, 'select'>;
const readOptions = {
  isolationLevel: 'repeatable read',
  readOnly: true,
} as const;
function identityWhere(identity: ChapterIdentity) {
  return and(
    eq(novelChapterTexts.projectId, identity.projectId),
    eq(novelChapterTexts.sourceOutlineId, identity.outlineId),
    eq(novelChapterTexts.sourceOutlineVersion, identity.outlineVersion),
    eq(novelChapterTexts.chapterNumber, identity.chapterNumber),
  );
}
function textDto(row: typeof novelChapterTexts.$inferSelect) {
  return parseStoredChapter({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
async function currentSources(reader: Reader, projectId: string) {
  const [row] = await reader
    .select({
      id: projects.id,
      outline: novelOutlines,
      proposalId: storyProposals.id,
      proposalVersion: storyProposals.version,
    })
    .from(projects)
    .leftJoin(novelOutlines, eq(novelOutlines.projectId, projects.id))
    .leftJoin(storyProposals, eq(storyProposals.projectId, projects.id))
    .where(eq(projects.id, projectId));
  if (!row) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
  let outline: SavedOutline | null = null;
  if (row.outline) {
    const parsed = SavedOutlineSchema.safeParse({
      ...row.outline,
      createdAt: row.outline.createdAt.toISOString(),
      updatedAt: row.outline.updatedAt.toISOString(),
    });
    if (!parsed.success)
      throw new AppError(
        'INTERNAL_ERROR',
        '已保存大纲数据损坏，请检查数据库',
        500,
      );
    outline = parsed.data;
  }
  return {
    outline,
    proposalId: row.proposalId,
    proposalVersion: row.proposalVersion,
  };
}
async function readText(reader: Reader, identity: ChapterIdentity) {
  const [row] = await reader
    .select()
    .from(novelChapterTexts)
    .where(identityWhere(identity));
  if (!row) return null;
  const text = textDto(row);
  if (
    chapterKey(identityFromSource(text.sourceSnapshot)) !== chapterKey(identity)
  )
    throw new AppError('INTERNAL_ERROR', '正文身份与读取目标不一致', 500);
  return text;
}
async function previousReference(reader: Reader, identity: ChapterIdentity) {
  if (identity.chapterNumber === 1) return null;
  const [row] = await reader
    .select({ id: novelChapterTexts.id, version: novelChapterTexts.version })
    .from(novelChapterTexts)
    .where(
      identityWhere({ ...identity, chapterNumber: identity.chapterNumber - 1 }),
    );
  return row ?? null;
}
function statusFor(
  identity: ChapterIdentity,
  source: Pick<ChapterSource, 'sourceProposalId' | 'sourceProposalVersion'> &
    Partial<Pick<ChapterSource, 'continuity'>>,
  current: Awaited<ReturnType<typeof currentSources>>,
  previous: { id: string; version: number } | null,
) {
  const outline = current.outline;
  return deriveChapterStatus(identity, source, {
    currentOutlineId: outline?.id ?? null,
    currentOutlineVersion: outline?.version ?? null,
    currentProposalId: current.proposalId,
    currentProposalVersion: current.proposalVersion,
    currentPreviousTextId: previous?.id ?? null,
    currentPreviousTextVersion: previous?.version ?? null,
    canGenerate:
      outline !== null &&
      outline.id === identity.outlineId &&
      outline.version === identity.outlineVersion &&
      outline.content.chapters.some(
        (chapter) => chapter.chapterNumber === identity.chapterNumber,
      ),
  });
}
async function textState(
  reader: Reader,
  identity: ChapterIdentity,
  current: Awaited<ReturnType<typeof currentSources>>,
  text: SavedChapterText | null,
) {
  const currentChapter =
    current.outline?.id === identity.outlineId &&
    current.outline.version === identity.outlineVersion
      ? current.outline.content.chapters.find(
          (chapter) => chapter.chapterNumber === identity.chapterNumber,
        )
      : null;
  const chapter =
    text?.sourceSnapshot.sourceOutlineContent.chapters[
      identity.chapterNumber - 1
    ] ?? currentChapter;
  if (!chapter)
    throw new AppError(
      'CHAPTER_NOT_FOUND',
      '该身份不是当前章节，也没有已保存的旧正文',
      404,
    );
  const source = text?.sourceSnapshot ?? current.outline;
  if (!source) throw new AppError('CHAPTER_NOT_FOUND', '没有章节来源', 404);
  const status = statusFor(
    identity,
    source,
    current,
    await previousReference(reader, identity),
  );
  const referenceOutline = status.canGenerate ? current.outline : null;
  const parsed = ChapterTextStateSchema.safeParse({
    identity,
    chapter,
    text,
    status,
    requirementReferences: referenceOutline
      ? [
          ...referenceOutline.sourceProposalContent.characters.map(
            ({ name }) => `人物·${name}`,
          ),
          '设定·故事主题',
          '设定·全篇大纲',
          ...referenceOutline.content.chapters
            .slice(0, identity.chapterNumber - 1)
            .map(
              ({ chapterNumber, title }) =>
                `大纲·第${chapterNumber}章 ${title}`,
            ),
        ]
      : [],
  });
  if (!parsed.success)
    throw new AppError('INTERNAL_ERROR', '正文读取结果格式异常', 500);
  return parsed.data;
}
export const chapterRepository = {
  async readCurrentBodies(projectId: string) {
    return getDb().transaction(async (tx) => {
      const { outline } = await currentSources(tx, projectId);
      if (!outline) return [];
      const chapters = await tx
        .select({
          chapterNumber: novelChapterTexts.chapterNumber,
          content: novelChapterTexts.content,
        })
        .from(novelChapterTexts)
        .where(
          and(
            eq(novelChapterTexts.projectId, projectId),
            eq(novelChapterTexts.sourceOutlineId, outline.id),
            eq(novelChapterTexts.sourceOutlineVersion, outline.version),
          ),
        );
      return chapters.map(({ chapterNumber, content }) => {
        const parsed = ChapterContentSchema.safeParse(content);
        if (!parsed.success)
          throw new AppError('INTERNAL_ERROR', '已保存正文格式异常', 500);
        return { chapterNumber, body: parsed.data.body };
      });
    }, readOptions);
  },
  async generationContext(
    identity: ChapterIdentity,
    includePrevious: boolean,
    includeOriginal = false,
  ) {
    return getDb().transaction(async (tx) => {
      const current = await currentSources(tx, identity.projectId);
      const previous =
        includePrevious && identity.chapterNumber > 1
          ? await readText(tx, {
              ...identity,
              chapterNumber: identity.chapterNumber - 1,
            })
          : null;
      const original = includeOriginal ? await readText(tx, identity) : null;
      return { outline: current.outline, previous, original };
    }, readOptions);
  },
  async status(identity: ChapterIdentity, rawSource: ChapterSource) {
    const source = parseStoredChapterSource(rawSource);
    if (chapterKey(identityFromSource(source)) !== chapterKey(identity))
      throw new AppError('CHAPTER_SOURCE_INVALID', '来源与章节身份不一致', 400);
    return getDb().transaction(
      async (tx) =>
        statusFor(
          identity,
          source,
          await currentSources(tx, identity.projectId),
          await previousReference(tx, identity),
        ),
      readOptions,
    );
  },
  async read(identity: ChapterIdentity) {
    return getDb().transaction(async (tx) => {
      const current = await currentSources(tx, identity.projectId);
      const text = await readText(tx, identity);
      return textState(tx, identity, current, text);
    }, readOptions);
  },
  async list(projectId: string) {
    return getDb().transaction(async (tx) => {
      const current = await currentSources(tx, projectId);
      // Read source snapshots for validation, but neither bodies nor snapshots go into the list response.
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
          title: sql<string>`${novelChapterTexts.content}->>'title'`,
          version: novelChapterTexts.version,
        })
        .from(novelChapterTexts)
        .where(eq(novelChapterTexts.projectId, projectId))
        .orderBy(
          desc(novelChapterTexts.sourceOutlineVersion),
          novelChapterTexts.chapterNumber,
        );
      const summaries = rows.map((row) => {
        const source = parseStoredChapterSource(row.sourceSnapshot);
        const identity = identityFromSource(source);
        for (const key of [
          'projectId',
          'sourceOutlineId',
          'sourceOutlineVersion',
          'chapterNumber',
          'sourceProposalId',
          'sourceProposalVersion',
        ] as const) {
          if (row[key] !== source[key])
            throw new AppError(
              'INTERNAL_ERROR',
              '正文列表身份与来源快照不一致',
              500,
            );
        }
        return { ...row, source, identity };
      });
      const byIdentity = new Map(
        summaries.map((row) => [chapterKey(row.identity), row]),
      );
      const makeSummary = (
        identity: ChapterIdentity,
        plan: ChapterSource['sourceOutlineContent']['chapters'][number],
        source: Pick<
          ChapterSource,
          'sourceProposalId' | 'sourceProposalVersion'
        > &
          Partial<Pick<ChapterSource, 'continuity'>>,
      ): ChapterSummary => {
        const saved = byIdentity.get(chapterKey(identity));
        const previous = byIdentity.get(
          chapterKey({
            ...identity,
            chapterNumber: identity.chapterNumber - 1,
          }),
        );
        return {
          identity,
          title: saved?.title ?? plan.title,
          summary: plan.summary,
          textId: saved?.id ?? null,
          textVersion: saved?.version ?? null,
          status: statusFor(
            identity,
            saved?.source ?? source,
            current,
            previous ?? null,
          ),
        };
      };
      const outline = current.outline;
      const currentChapters = outline
        ? outline.content.chapters.map((chapter) =>
            makeSummary(
              {
                projectId,
                outlineId: outline.id,
                outlineVersion: outline.version,
                chapterNumber: chapter.chapterNumber,
              },
              chapter,
              outline,
            ),
          )
        : [];
      const groups = new Map<
        string,
        {
          outlineId: string;
          outlineVersion: number;
          chapters: ChapterSummary[];
        }
      >();
      for (const row of summaries) {
        if (
          outline?.id === row.identity.outlineId &&
          outline.version === row.identity.outlineVersion
        )
          continue;
        const key = `${row.identity.outlineId}:${row.identity.outlineVersion}`;
        if (!groups.has(key))
          groups.set(key, {
            outlineId: row.identity.outlineId,
            outlineVersion: row.identity.outlineVersion,
            chapters: [],
          });
        groups
          .get(key)!
          .chapters.push(
            makeSummary(
              row.identity,
              row.source.sourceOutlineContent.chapters[
                row.identity.chapterNumber - 1
              ],
              row.source,
            ),
          );
      }
      const parsed = ChapterListSchema.safeParse({
        currentOutline: outline
          ? { id: outline.id, version: outline.version }
          : null,
        currentChapters,
        oldGroups: [...groups.values()],
      });
      if (!parsed.success)
        throw new AppError('INTERNAL_ERROR', '正文列表数据格式异常', 500);
      return parsed.data;
    }, readOptions);
  },
  async startRun(
    identity: ChapterIdentity,
    provider: string,
    model: string,
    source: ChapterSource,
    mode?: 'continuation',
  ) {
    const inputSnapshot = ChapterSourceSchema.parse(source);
    if (chapterKey(identityFromSource(inputSnapshot)) !== chapterKey(identity))
      throw new AppError(
        'CHAPTER_SOURCE_INVALID',
        '生成记录与章节身份不一致',
        400,
      );
    const [row] = await getDb()
      .insert(generationRuns)
      .values({
        projectId: identity.projectId,
        kind: 'novel_chapter',
        status: 'running',
        provider,
        model,
        inputSnapshot: mode ? { mode, source: inputSnapshot } : inputSnapshot,
      })
      .returning({ id: generationRuns.id });
    return row.id;
  },
  async save(identity: ChapterIdentity, raw: SaveChapterText) {
    const input = SaveChapterTextSchema.parse(raw);
    return getDb().transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, identity.projectId))
        .for('update');
      if (!project) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
      let source: ChapterSource;
      if (input.source.mode === 'existing') {
        const existing = await readText(tx, identity);
        if (!existing)
          throw new AppError(
            'CHAPTER_TEXT_NOT_FOUND',
            '尚无该身份的正式正文，请重新加载后保存',
            404,
          );
        source = existing.sourceSnapshot;
      } else if (input.source.mode === 'manual') {
        const { outline } = await currentSources(tx, identity.projectId);
        source = chapterSource(
          identity,
          outline,
          {
            targetCharacters:
              outline?.generationInput.targetChapterCharacters ?? 1500,
            additionalRequirements: '',
            continuity: {
              mode: identity.chapterNumber === 1 ? 'none' : 'outline_only',
            },
          },
          null,
        );
      } else {
        const [run] = await tx
          .select()
          .from(generationRuns)
          .where(eq(generationRuns.id, input.source.generationRunId));
        source = sourceFromChapterRun(identity, run);
        if (source.revision) {
          const original = await readText(tx, identity);
          if (
            input.expectedVersion !== source.revision.baseVersion ||
            original?.version !== source.revision.baseVersion ||
            original.id !== source.revision.baseTextId
          )
            throw new AppError(
              'VERSION_CONFLICT',
              '改稿依据的原稿版本已变化，请重新加载后再生成改稿',
              409,
            );
        }
      }
      const [outline] = await tx
        .select({ id: novelOutlines.id, version: novelOutlines.version })
        .from(novelOutlines)
        .where(
          and(
            eq(novelOutlines.id, source.sourceOutlineId),
            eq(novelOutlines.projectId, identity.projectId),
          ),
        );
      const [proposal] = await tx
        .select({ id: storyProposals.id })
        .from(storyProposals)
        .where(
          and(
            eq(storyProposals.id, source.sourceProposalId),
            eq(storyProposals.projectId, identity.projectId),
          ),
        );
      if (!outline || !proposal)
        throw new AppError(
          'CHAPTER_SOURCE_INVALID',
          '正文来源大纲或提案不属于当前项目',
          400,
        );
      if (
        input.source.mode === 'generation' &&
        source.revision &&
        outline.version !== identity.outlineVersion
      )
        throw new AppError(
          'OUTLINE_VERSION_CHANGED',
          '改稿所属的大纲已更新，请重新加载章节',
          409,
        );
      const now = new Date();
      let row: typeof novelChapterTexts.$inferSelect | undefined;
      if (input.expectedVersion === null) {
        [row] = await tx
          .insert(novelChapterTexts)
          .values({
            projectId: identity.projectId,
            sourceOutlineId: source.sourceOutlineId,
            sourceOutlineVersion: source.sourceOutlineVersion,
            chapterNumber: source.chapterNumber,
            sourceProposalId: source.sourceProposalId,
            sourceProposalVersion: source.sourceProposalVersion,
            sourceSnapshot: source,
            content: input.content,
          })
          .onConflictDoNothing({
            target: [
              novelChapterTexts.projectId,
              novelChapterTexts.sourceOutlineId,
              novelChapterTexts.sourceOutlineVersion,
              novelChapterTexts.chapterNumber,
            ],
          })
          .returning();
      } else {
        [row] = await tx
          .update(novelChapterTexts)
          .set({
            sourceProposalId: source.sourceProposalId,
            sourceProposalVersion: source.sourceProposalVersion,
            sourceSnapshot: source,
            content: input.content,
            version: input.expectedVersion + 1,
            updatedAt: now,
          })
          .where(
            and(
              identityWhere(identity),
              eq(novelChapterTexts.version, input.expectedVersion),
            ),
          )
          .returning();
      }
      if (!row)
        throw new AppError(
          'VERSION_CONFLICT',
          '正文已被其他页面保存，请确认后重新加载',
          409,
        );
      const text = textDto(row);
      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(eq(projects.id, identity.projectId));
      return textState(
        tx,
        identity,
        await currentSources(tx, identity.projectId),
        text,
      );
    });
  },
};
