import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
const { database } = vi.hoisted(() => ({
  database: { transaction: vi.fn(), select: vi.fn() },
}));
vi.mock('../packages/db/src/client', () => ({ getDb: () => database }));
import { outlineRepository } from '../apps/web/src/server/repositories/outline-repository';
import {
  projectId,
  otherProjectId,
  source,
  proposal,
  runId,
  outlineId,
  outline,
} from './outline-fixtures';
// Use the installed ORM's SQL compiler without a driver or database connection.
const { PgDialect } = createRequire(
  new URL('../packages/db/package.json', import.meta.url),
)('drizzle-orm/pg-core');
const date = new Date('2026-11-15T00:00:00.000Z');
const stored = {
  ...source,
  id: outlineId,
  projectId,
  content: outline,
  version: 1,
  createdAt: date,
  updatedAt: date,
};
const run = {
  projectId,
  kind: 'novel_outline',
  status: 'succeeded',
  inputSnapshot: source,
};
function selectQuery(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const query = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    then: promise.then.bind(promise),
    leftJoin: vi.fn(),
  };
  query.from.mockReturnValue(query);
  query.where.mockReturnValue(query);
  query.for.mockReturnValue(promise);
  query.leftJoin.mockReturnValue(query);
  return query;
}
function setup(
  selects: unknown[][],
  savedRows: unknown[] = [{ ...stored, version: 2 }],
) {
  const select = vi.fn();
  for (const rows of selects) select.mockReturnValueOnce(selectQuery(rows));
  const updateWhere = vi
    .fn()
    .mockReturnValue({ returning: async () => savedRows });
  const set = vi.fn().mockReturnValue({ where: updateWhere });
  const conflict = vi
    .fn()
    .mockReturnValue({ returning: async () => savedRows });
  const values = vi.fn().mockReturnValue({ onConflictDoNothing: conflict });
  const tx = {
    select,
    insert: vi.fn().mockReturnValue({ values }),
    update: vi.fn().mockReturnValue({ set }),
  };
  database.transaction.mockImplementation(async (work) => work(tx));
  return { tx, values, set, updateWhere, conflict };
}
beforeEach(() => vi.clearAllMocks());
describe('大纲保存 Repository（SQL构造与事务替身，不验证数据库并发）', () => {
  it('首次保存从成功记录取可信快照，并使用唯一冲突保护', async () => {
    const { values, conflict } = setup(
      [[{ id: projectId }], [], [run], [{ id: proposal.id, version: 2 }]],
      [stored],
    );
    const result = await outlineRepository.save(projectId, {
      content: outline,
      expectedVersion: null,
      source: { mode: 'generation', generationRunId: runId },
    });
    expect(values).toHaveBeenCalledWith({
      projectId,
      ...source,
      content: outline,
    });
    expect(conflict).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      currentProposalVersion: 2,
      isOutdated: true,
      outline: { sourceProposalVersion: 1 },
    });
  });
  it('修改已有大纲保留旧来源，不读取新生成记录；更新SQL包含项目及版本条件', async () => {
    const { set, updateWhere, tx } = setup([
      [{ id: projectId }],
      [stored],
      [{ id: proposal.id, version: 2 }],
    ]);
    await outlineRepository.save(projectId, {
      content: { ...outline, synopsis: '人工更新梗概' },
      expectedVersion: 1,
      source: { mode: 'existing' },
    });
    expect(set.mock.calls[0][0]).toMatchObject({
      ...source,
      version: 2,
      content: { synopsis: '人工更新梗概' },
    });
    const query = new PgDialect().sqlToQuery(updateWhere.mock.calls[0][0]) as {
      sql: string;
      params: unknown[];
    };
    expect(query.sql).toContain('"novel_outlines"."version"');
    expect(query.sql).toContain('"novel_outlines"."project_id"');
    expect(query.params).toEqual([projectId, 1]);
    expect(tx.select).toHaveBeenCalledTimes(3);
    expect(tx.update).toHaveBeenCalledTimes(2);
  });
  it.each([
    null,
    { ...run, projectId: otherProjectId },
    { ...run, kind: 'story_proposal' },
    { ...run, status: 'failed' },
  ])('非法生成记录不能进入写入路径 %#', async (record) => {
    const { tx } = setup([[{ id: projectId }], [], record ? [record] : []]);
    await expect(
      outlineRepository.save(projectId, {
        content: outline,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'OUTLINE_SOURCE_INVALID' });
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('即使记录合法，来源提案仍必须属于当前项目', async () => {
    const { tx } = setup([[{ id: projectId }], [], [run], []]);
    await expect(
      outlineRepository.save(projectId, {
        content: outline,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'OUTLINE_SOURCE_INVALID' });
    expect(tx.insert).not.toHaveBeenCalled();
  });
  it('更新版本冲突不重试、不触碰项目时间', async () => {
    const { tx, updateWhere } = setup(
      [[{ id: projectId }], [stored], [{ id: proposal.id, version: 2 }]],
      [],
    );
    await expect(
      outlineRepository.save(projectId, {
        content: outline,
        expectedVersion: 1,
        source: { mode: 'existing' },
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
    expect(updateWhere).toHaveBeenCalledOnce();
    expect(tx.update).toHaveBeenCalledOnce();
  });
  it('并发首次保存未插入时返回409，不更新项目时间', async () => {
    const { tx, conflict } = setup(
      [[{ id: projectId }], [], [run], [{ id: proposal.id, version: 1 }]],
      [],
    );
    await expect(
      outlineRepository.save(projectId, {
        content: outline,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(conflict).toHaveBeenCalledOnce();
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('人工保存不能改变来源记录固定的章节数', async () => {
    const { tx } = setup([
      [{ id: projectId }],
      [stored],
      [{ id: proposal.id, version: 1 }],
    ]);
    await expect(
      outlineRepository.save(projectId, {
        content: { ...outline, chapters: outline.chapters.slice(0, 3) },
        expectedVersion: 1,
        source: { mode: 'existing' },
      }),
    ).rejects.toThrow();
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('单条联表读取返回旧大纲和最新提案版本，明确标记过时', async () => {
    database.select.mockReturnValue(
      selectQuery([
        {
          projectId,
          proposalId: proposal.id,
          proposalVersion: 2,
          outline: stored,
        },
      ]),
    );
    await expect(outlineRepository.read(projectId)).resolves.toMatchObject({
      currentProposalVersion: 2,
      isOutdated: true,
      outline: { content: outline, sourceProposalVersion: 1 },
    });
  });
  it('项目存在但没有大纲与项目不存在可区分', async () => {
    database.select.mockReturnValueOnce(
      selectQuery([
        {
          projectId,
          proposalId: proposal.id,
          proposalVersion: 1,
          outline: null,
        },
      ]),
    );
    await expect(outlineRepository.read(projectId)).resolves.toMatchObject({
      outline: null,
      currentProposalVersion: 1,
      isOutdated: false,
    });
    database.select.mockReturnValueOnce(selectQuery([]));
    await expect(outlineRepository.read(projectId)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
  });
});
