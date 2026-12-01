import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '@storyforge/db/client';
import {
  projects,
  storyProposals,
  generationRuns,
} from '@storyforge/db/schema';
import {
  BriefSchema,
  StoryProposalSchema,
  ProjectSchema,
  SavedProposalSchema,
  SaveProposalSchema,
  type ProjectInput,
  type SaveProposal,
} from '@storyforge/ai/schemas';
import { AppError } from '../services/errors';

function projectDto(row: typeof projects.$inferSelect) {
  return ProjectSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
function proposalDto(row: typeof storyProposals.$inferSelect) {
  return SavedProposalSchema.parse({
    ...row,
    brief: BriefSchema.parse(row.brief),
    content: StoryProposalSchema.parse(row.content),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
export const storyRepository = {
  async listProjects() {
    const rows = await getDb()
      .select()
      .from(projects)
      .orderBy(desc(projects.updatedAt));
    return rows.map(projectDto);
  },
  async createProject(input: ProjectInput) {
    const [row] = await getDb().insert(projects).values(input).returning();
    return projectDto(row);
  },
  async getProject(id: string) {
    const [row] = await getDb()
      .select()
      .from(projects)
      .where(eq(projects.id, id));
    return row ? projectDto(row) : null;
  },
  async updateProject(id: string, input: ProjectInput) {
    const [row] = await getDb()
      .update(projects)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(projects.id, id))
      .returning();
    if (!row) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
    return projectDto(row);
  },
  async getProposal(projectId: string) {
    const [row] = await getDb()
      .select()
      .from(storyProposals)
      .where(eq(storyProposals.projectId, projectId));
    return row ? proposalDto(row) : null;
  },
  async saveProposal(projectId: string, raw: SaveProposal) {
    const input = SaveProposalSchema.parse(raw);
    return getDb().transaction(async (tx) => {
      // Lock the project row first: a consistent lock order also serializes first saves.
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, projectId))
        .for('update');
      if (!project) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
      const now = new Date();
      let row: typeof storyProposals.$inferSelect | undefined;
      if (input.expectedVersion === null) {
        [row] = await tx
          .insert(storyProposals)
          .values({ projectId, brief: input.brief, content: input.content })
          .onConflictDoNothing({ target: storyProposals.projectId })
          .returning();
      } else {
        [row] = await tx
          .update(storyProposals)
          .set({
            brief: input.brief,
            content: input.content,
            version: input.expectedVersion + 1,
            updatedAt: now,
          })
          .where(
            and(
              eq(storyProposals.projectId, projectId),
              eq(storyProposals.version, input.expectedVersion),
            ),
          )
          .returning();
      }
      if (!row)
        throw new AppError(
          'VERSION_CONFLICT',
          '提案已被其他页面修改，请确认后重新加载',
          409,
        );
      await tx
        .update(projects)
        .set({ updatedAt: now })
        .where(eq(projects.id, projectId));
      return proposalDto(row);
    });
  },
  async startRun(projectId: string, provider: string, model: string) {
    const [row] = await getDb()
      .insert(generationRuns)
      .values({
        projectId,
        provider,
        model,
        status: 'running',
        kind: 'story_proposal',
      })
      .returning({ id: generationRuns.id });
    return row.id;
  },
  async finishRun(
    id: string,
    status: 'succeeded' | 'failed',
    durationMs: number,
    errorCode: string | null,
  ) {
    const rows = await getDb()
      .update(generationRuns)
      .set({ status, durationMs, errorCode, finishedAt: new Date() })
      .where(
        and(eq(generationRuns.id, id), eq(generationRuns.status, 'running')),
      )
      .returning({ id: generationRuns.id });
    if (rows.length !== 1) throw new Error('GENERATION_RECORD_ERROR');
  },
};
