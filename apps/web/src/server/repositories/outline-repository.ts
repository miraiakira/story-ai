import 'server-only';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@storyforge/db/client';
import {
  projects,
  storyProposals,
  novelOutlines,
  generationRuns,
} from '@storyforge/db/schema';
import {
  SavedOutlineSchema,
  OutlineSourceSchema,
  SaveOutlineSchema,
  outlineForChapterCount,
  type SaveOutline,
  type OutlineSource,
  type OutlineState,
} from '@storyforge/ai/outline-schemas';
import { AppError } from '../services/errors';
import { sourceFromGenerationRun, isOutlineOutdated } from './outline-source';

function outlineDto(row: typeof novelOutlines.$inferSelect) {
  const result = SavedOutlineSchema.safeParse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
  if (!result.success)
    throw new AppError(
      'INTERNAL_ERROR',
      '已保存大纲数据格式异常，请检查数据库',
      500,
    );
  return result.data;
}
function state(
  row: typeof novelOutlines.$inferSelect | undefined,
  proposal: { id: string; version: number } | undefined,
): OutlineState {
  const outline = row ? outlineDto(row) : null;
  return {
    outline,
    currentProposalId: proposal?.id ?? null,
    currentProposalVersion: proposal?.version ?? null,
    isOutdated: isOutlineOutdated(outline, proposal ?? null),
  };
}
export const outlineRepository = {
  async read(projectId: string): Promise<OutlineState> {
    // One SQL statement produces a consistent current-version/source view.
    const [row] = await getDb()
      .select({
        projectId: projects.id,
        proposalId: storyProposals.id,
        proposalVersion: storyProposals.version,
        outline: novelOutlines,
      })
      .from(projects)
      .leftJoin(storyProposals, eq(storyProposals.projectId, projects.id))
      .leftJoin(novelOutlines, eq(novelOutlines.projectId, projects.id))
      .where(eq(projects.id, projectId));
    if (!row) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
    const proposal =
      row.proposalId && row.proposalVersion
        ? { id: row.proposalId, version: row.proposalVersion }
        : undefined;
    return state(row.outline ?? undefined, proposal);
  },
  async startRun(
    projectId: string,
    provider: string,
    model: string,
    rawSource: OutlineSource,
  ) {
    const inputSnapshot = OutlineSourceSchema.parse(rawSource);
    const [run] = await getDb()
      .insert(generationRuns)
      .values({
        projectId,
        provider,
        model,
        kind: 'novel_outline',
        status: 'running',
        inputSnapshot,
      })
      .returning({ id: generationRuns.id });
    return run.id;
  },
  async save(projectId: string, raw: SaveOutline): Promise<OutlineState> {
    const input = SaveOutlineSchema.parse(raw);
    return getDb().transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, projectId))
        .for('update');
      if (!project) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
      const [existing] = await tx
        .select()
        .from(novelOutlines)
        .where(eq(novelOutlines.projectId, projectId));
      let source: OutlineSource;
      if (input.source.mode === 'existing') {
        if (!existing)
          throw new AppError(
            'OUTLINE_NOT_FOUND',
            '尚无正式大纲，首次保存需采用候选稿',
            404,
          );
        // Read trusted stored source, never the current proposal's replacement content.
        source = OutlineSourceSchema.parse(outlineDto(existing));
      } else {
        const [run] = await tx
          .select()
          .from(generationRuns)
          .where(eq(generationRuns.id, input.source.generationRunId));
        source = sourceFromGenerationRun(projectId, run);
      }
      const [proposal] = await tx
        .select({ id: storyProposals.id, version: storyProposals.version })
        .from(storyProposals)
        .where(
          and(
            eq(storyProposals.id, source.sourceProposalId),
            eq(storyProposals.projectId, projectId),
          ),
        );
      if (!proposal)
        throw new AppError(
          'OUTLINE_SOURCE_INVALID',
          '来源提案不属于当前作品或已不存在',
          400,
        );
      const content = outlineForChapterCount(
        source.generationInput.chapterCount,
      ).parse(input.content);
      const now = new Date();
      let saved: typeof novelOutlines.$inferSelect | undefined;
      if (input.expectedVersion === null) {
        [saved] = await tx
          .insert(novelOutlines)
          .values({ projectId, ...source, content })
          .onConflictDoNothing({ target: novelOutlines.projectId })
          .returning();
      } else {
        [saved] = await tx
          .update(novelOutlines)
          .set({
            ...source,
            content,
            version: input.expectedVersion + 1,
            updatedAt: now,
          })
          .where(
            and(
              eq(novelOutlines.projectId, projectId),
              eq(novelOutlines.version, input.expectedVersion),
            ),
          )
          .returning();
      }
      if (!saved)
        throw new AppError(
          'VERSION_CONFLICT',
          '大纲已被其他页面修改，请确认后重新加载',
          409,
        );
      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(eq(projects.id, projectId));
      return state(saved, proposal);
    });
  },
};
