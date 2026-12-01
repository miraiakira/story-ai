import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { StoryFactSchema, type StoryFactInput } from '@storyforge/ai/schemas';
import { getDb } from '@storyforge/db/client';
import { storyFacts } from '@storyforge/db/schema';
import { AppError } from '../services/errors';

function factDto({
  id,
  title,
  content,
  version,
  updatedAt,
}: typeof storyFacts.$inferSelect) {
  return StoryFactSchema.parse({
    id,
    title,
    content,
    version,
    updatedAt: updatedAt.toISOString(),
  });
}

export const storyFactRepository = {
  async list(projectId: string) {
    const rows = await getDb()
      .select()
      .from(storyFacts)
      .where(eq(storyFacts.projectId, projectId))
      .orderBy(desc(storyFacts.updatedAt), desc(storyFacts.id));
    return rows.map(factDto);
  },
  async create(projectId: string, input: StoryFactInput) {
    const [row] = await getDb()
      .insert(storyFacts)
      .values({ projectId, ...input })
      .returning();
    return factDto(row);
  },
  async update(
    projectId: string,
    id: string,
    expectedVersion: number,
    input: StoryFactInput,
  ) {
    const [row] = await getDb()
      .update(storyFacts)
      .set({
        ...input,
        version: sql`${storyFacts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(storyFacts.projectId, projectId),
          eq(storyFacts.id, id),
          eq(storyFacts.version, expectedVersion),
        ),
      )
      .returning();
    if (!row)
      throw new AppError(
        'VERSION_CONFLICT',
        '这条事实已变更或不存在，请刷新事实库后重试',
        409,
      );
    return factDto(row);
  },
};
