import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { StoryFactInputSchema } from '../packages/ai/src/schemas';
import { storyFactRepository } from '../apps/web/src/server/repositories/story-fact-repository';
import { chapterSource } from '../apps/web/src/server/repositories/chapter-source';
import { identity, projectId, request, savedOutline } from './chapter-fixtures';

vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
const { database } = vi.hoisted(() => ({ database: { update: vi.fn() } }));
vi.mock('../packages/db/src/client', () => ({ getDb: () => database }));

const { PgDialect } = createRequire(
  new URL('../packages/db/package.json', import.meta.url),
)('drizzle-orm/pg-core');
const id = 'b871bc41-4394-4e72-9e8c-e462781f8979';
const input = { title: '原表归属', content: '原表仍在父亲手中。' };

function mockUpdate(rows: unknown[]) {
  const where = vi.fn().mockReturnValue({ returning: async () => rows });
  database.update.mockReturnValue({ set: vi.fn().mockReturnValue({ where }) });
  return where;
}

describe('剧情事实库', () => {
  it('拒绝空内容和超长事实，保留有效正文换行', () => {
    expect(
      StoryFactInputSchema.safeParse({ ...input, content: '  ' }).success,
    ).toBe(false);
    expect(
      StoryFactInputSchema.safeParse({ ...input, content: '字'.repeat(601) })
        .success,
    ).toBe(false);
    expect(
      StoryFactInputSchema.parse({
        ...input,
        content: ' 原表在父亲手中。\n护士未见过。 ',
      }).content,
    ).toBe('原表在父亲手中。\n护士未见过。');
  });

  it('更新 SQL 同时按作品、事实 ID 和版本匹配，无命中返回冲突', async () => {
    const where = mockUpdate([]);
    await expect(
      storyFactRepository.update(projectId, id, 1, input),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      status: 409,
    });
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.params).toEqual([projectId, id, 1]);
  });

  it('事实库更新后，先前生成的正文来源保留当时插入的事实原文', async () => {
    const updated = { ...input, content: '原表现在在女儿手中。' };
    mockUpdate([{ ...updated, id, version: 2, updatedAt: new Date() }]);
    const source = chapterSource(
      identity,
      savedOutline,
      {
        ...request,
        writingConstraints: { continuityFacts: input.content },
      },
      null,
    );
    await expect(
      storyFactRepository.update(projectId, id, 1, updated),
    ).resolves.toMatchObject({
      version: 2,
      content: updated.content,
    });
    expect(source.generationInput.writingConstraints?.continuityFacts).toBe(
      input.content,
    );
  });
});
