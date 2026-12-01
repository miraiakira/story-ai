import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
const { database } = vi.hoisted(() => ({ database: { transaction: vi.fn() } }));
vi.mock('../packages/db/src/client', () => ({ getDb: () => database }));
import { manuscriptRepository } from '../apps/web/src/server/repositories/manuscript-repository';
import { ManuscriptService } from '../apps/web/src/server/services/manuscript-service';
import {
  selection,
  manuscriptOutline,
  manuscriptText,
  projectId,
  proposal,
} from './manuscript-fixtures';
const { PgDialect } = createRequire(
  new URL('../packages/db/package.json', import.meta.url),
)('drizzle-orm/pg-core');
const date = new Date('2026-11-17T12:00:00.000Z');
const row = (text: ReturnType<typeof manuscriptText>) => ({
  ...text,
  createdAt: date,
  updatedAt: date,
});
const current = (
  outline: ReturnType<typeof manuscriptOutline> | null = manuscriptOutline(),
) => ({
  id: projectId,
  title: '作品项目名',
  outline: outline ? { ...outline, createdAt: date, updatedAt: date } : null,
  proposalId: proposal.id,
  proposalVersion: 1,
});
function query(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const result = {
    from: vi.fn(),
    where: vi.fn(),
    leftJoin: vi.fn(),
    orderBy: vi.fn(),
    then: promise.then.bind(promise),
  };
  for (const key of ['from', 'where', 'leftJoin', 'orderBy'] as const)
    result[key].mockReturnValue(result);
  return result;
}
function setup(selects: unknown[][]) {
  const queries = selects.map(query);
  const select = vi.fn();
  queries.forEach((result) => select.mockReturnValueOnce(result));
  const tx = { select, insert: vi.fn(), update: vi.fn(), delete: vi.fn() };
  database.transaction.mockImplementation(async (work) => work(tx));
  return { queries, tx };
}
const compile = (condition: unknown) =>
  new PgDialect().sqlToQuery(condition) as { sql: string; params: unknown[] };
beforeEach(() => vi.clearAllMocks());
describe('整稿Repository：只读事务与SQL构造替身', () => {
  it('SQL限定项目、大纲ID和版本，元信息和正文处于同一一致性快照，无写入', async () => {
    const { queries, tx } = setup([
      [current()],
      [row(manuscriptText(3)), row(manuscriptText(1))],
    ]);
    const snapshot = await manuscriptRepository.readSnapshot(selection);
    expect(snapshot.selection).toEqual(selection);
    expect(snapshot.savedChapters).toBe(2);
    expect(snapshot.chapters.map((chapter) => chapter.chapterNumber)).toEqual([
      1, 2, 3,
    ]);
    const where = compile(queries[1].where.mock.calls[0][0]);
    expect(where.params).toEqual([
      projectId,
      selection.outlineId,
      selection.outlineVersion,
    ]);
    for (const field of [
      'project_id',
      'source_outline_id',
      'source_outline_version',
    ])
      expect(where.sql).toContain(`"novel_chapter_texts"."${field}"`);
    expect(database.transaction).toHaveBeenCalledOnce();
    expect(database.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
    expect(tx.select).toHaveBeenCalledTimes(2);
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });
  it('当前大纲无正文可以读取，但未知旧版本不能伪造', async () => {
    setup([[current()], []]);
    await expect(
      manuscriptRepository.readSnapshot(selection),
    ).resolves.toMatchObject({
      savedChapters: 0,
      isComplete: false,
      missingChapterNumbers: [1, 2, 3],
    });
    setup([[current(manuscriptOutline(3, 2))], []]);
    await expect(
      manuscriptRepository.readSnapshot(selection),
    ).rejects.toMatchObject({
      code: 'MANUSCRIPT_VERSION_NOT_FOUND',
      status: 404,
    });
  });
  it('旧版快照恢复五章旧稿，新三章大纲不补缺也不改书名', async () => {
    const old = manuscriptOutline(5, 1, '旧标题');
    setup([
      [current(manuscriptOutline(3, 2, '新标题'))],
      [row(manuscriptText(1, old)), row(manuscriptText(5, old))],
    ]);
    const snapshot = await manuscriptRepository.readSnapshot(selection);
    expect(snapshot).toMatchObject({
      manuscriptTitle: '旧标题',
      totalChapters: 5,
      missingChapterNumbers: [2, 3, 4],
      outlineOutdated: true,
    });
  });
  it('版本列表包括空的当前版本和有正文的旧版本，不查询body', async () => {
    const { tx } = setup([
      [current(manuscriptOutline(3, 2, '当前书名'))],
      [row(manuscriptText(1)), row(manuscriptText(3))],
    ]);
    const options = await manuscriptRepository.listVersions(projectId);
    expect(options).toMatchObject([
      {
        outlineVersion: 2,
        isCurrent: true,
        savedChapters: 0,
        title: '当前书名',
      },
      {
        outlineVersion: 1,
        isCurrent: false,
        savedChapters: 2,
        title: '所选版本的小说标题',
      },
    ]);
    const projection = tx.select.mock.calls[1][0];
    expect(projection).toHaveProperty('sourceSnapshot');
    expect(projection).not.toHaveProperty('content');
    expect(projection).not.toHaveProperty('body');
    expect(options.every((option) => option.totalChapters === 3)).toBe(true);
    expect(JSON.stringify(options)).not.toContain('sourceSnapshot');
  });
  it('项目存在但无大纲和正文，版本选项为空；项目不存在404', async () => {
    setup([[current(null)], []]);
    await expect(manuscriptRepository.listVersions(projectId)).resolves.toEqual(
      [],
    );
    setup([[]]);
    await expect(
      manuscriptRepository.listVersions(projectId),
    ).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND', status: 404 });
  });
  it('版本列表不能随意使用同版本互相矛盾的快照', async () => {
    const second = row(manuscriptText(3));
    second.sourceSnapshot.sourceOutlineContent = {
      ...second.sourceSnapshot.sourceOutlineContent,
      title: '另一份矛盾快照',
    };
    setup([
      [current(manuscriptOutline(3, 2))],
      [row(manuscriptText(1)), second],
    ]);
    await expect(
      manuscriptRepository.listVersions(projectId),
    ).rejects.toMatchObject({
      code: 'MANUSCRIPT_SOURCE_INCONSISTENT',
      status: 500,
    });
  });
  it.each(['body', 'source', 'identity'])(
    '损坏的%s返回安全500，不跳过章节',
    async (field) => {
      const broken = structuredClone(row(manuscriptText(3)));
      if (field === 'body') broken.content.body = ' ';
      else if (field === 'source')
        broken.sourceSnapshot = {} as typeof broken.sourceSnapshot;
      else broken.sourceOutlineVersion = 2;
      setup([[current()], [row(manuscriptText(1)), broken]]);
      await expect(
        manuscriptRepository.readSnapshot(selection),
      ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 500 });
    },
  );
  it('防御式拒绝查询替身混入其他版本，不把它凑成完整稿', async () => {
    setup([
      [current()],
      [row(manuscriptText(1)), row(manuscriptText(2, manuscriptOutline(3, 2)))],
    ]);
    await expect(
      manuscriptRepository.readSnapshot(selection),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });
  it('前章和当前提案更新在同一快照中被识别，正文编辑版本保留', async () => {
    const first = manuscriptText(1);
    first.version = 4;
    const second = manuscriptText(2);
    second.version = 3;
    second.sourceSnapshot.continuity = {
      mode: 'previous_saved',
      previousChapterNumber: 1,
      previousTextId: first.id,
      previousTextVersion: 1,
      excerpt: first.content.body,
      truncated: false,
    };
    setup([[{ ...current(), proposalVersion: 2 }], [row(first), row(second)]]);
    const snapshot = await manuscriptRepository.readSnapshot(selection);
    expect(snapshot.proposalOutdatedChapterNumbers).toEqual([1, 2]);
    expect(snapshot.continuityOutdatedChapterNumbers).toEqual([2]);
    expect(snapshot.chapters[1].text?.version).toBe(3);
    expect(snapshot.chapters[1].text).not.toHaveProperty('sourceSnapshot');
  });
  it('读取查询只选中一个来源版本，旧版本不会继承当前标题', async () => {
    const { queries } = setup([
      [current(manuscriptOutline(3, 2, '最新标题'))],
      [row(manuscriptText(1))],
    ]);
    const snapshot = await manuscriptRepository.readSnapshot(selection);
    expect(snapshot.manuscriptTitle).toBe('所选版本的小说标题');
    expect(compile(queries[1].where.mock.calls[0][0]).params).toContain(1);
  });
});
describe('整稿Service输入边界', () => {
  it('严格验证路径身份和项目UUID，不能提交自报标题或正文', async () => {
    const repository = {
      listVersions: vi.fn().mockResolvedValue([]),
      readSnapshot: vi.fn().mockResolvedValue({}),
    };
    const service = new ManuscriptService(repository);
    expect(() => service.listVersions('not-uuid')).toThrow();
    expect(() =>
      service.readSnapshot({
        ...selection,
        projectTitle: '客户端自报',
        body: '伪造正文',
      }),
    ).toThrow();
    expect(repository.listVersions).not.toHaveBeenCalled();
    expect(repository.readSnapshot).not.toHaveBeenCalled();
    await service.readSnapshot(selection);
    expect(repository.readSnapshot).toHaveBeenCalledExactlyOnceWith(selection);
  });
});
