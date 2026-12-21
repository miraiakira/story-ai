import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
const { database } = vi.hoisted(() => ({ database: { transaction: vi.fn() } }));
vi.mock('../packages/db/src/client', () => ({ getDb: () => database }));
import { chapterRepository } from '../apps/web/src/server/repositories/chapter-repository';
import {
  identity,
  savedOutline,
  savedText,
  source,
  content,
  runId,
  proposal,
  projectId,
  makeSaved,
} from './chapter-fixtures';
const { PgDialect } = createRequire(
  new URL('../packages/db/package.json', import.meta.url),
)('drizzle-orm/pg-core');
const date = new Date('2026-11-15T00:00:00.000Z');
const row = { ...savedText, createdAt: date, updatedAt: date };
const outlineRow = { ...savedOutline, createdAt: date, updatedAt: date };
const current = {
  id: projectId,
  outline: outlineRow,
  proposalId: proposal.id,
  proposalVersion: 1,
};
const run = {
  projectId,
  kind: 'novel_chapter',
  status: 'succeeded',
  inputSnapshot: source,
};
function query(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const result = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    leftJoin: vi.fn(),
    orderBy: vi.fn(),
    then: promise.then.bind(promise),
  };
  for (const name of ['from', 'where', 'leftJoin', 'orderBy'] as const)
    result[name].mockReturnValue(result);
  result.for.mockReturnValue(promise);
  return result;
}
function setup(
  selects: unknown[][],
  savedRows: unknown[] = [{ ...row, version: 2 }],
) {
  const queries = selects.map(query);
  const select = vi.fn();
  queries.forEach((item) => select.mockReturnValueOnce(item));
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
  return { tx, queries, set, values, conflict, updateWhere };
}
const compiled = (condition: unknown) =>
  new PgDialect().sqlToQuery(condition) as { sql: string; params: unknown[] };
beforeEach(() => vi.clearAllMocks());
describe('正文Repository：真实SQL构造与事务替身，不验证数据库锁', () => {
  it('空章节可直接保存人工正文，来源由当前大纲建立', async () => {
    const manual = {
      ...row,
      content: { title: '作者起笔', body: '　　门开了。' },
    };
    const { tx, values } = setup(
      [
        [{ id: projectId }],
        [current],
        [{ id: identity.outlineId, version: 1 }],
        [{ id: proposal.id }],
        [current],
      ],
      [manual],
    );
    const result = await chapterRepository.save(identity, {
      content: manual.content,
      expectedVersion: null,
      source: { mode: 'manual' },
    });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceSnapshot: expect.objectContaining({
          sourceOutlineContent: savedOutline.content,
        }),
        content: manual.content,
      }),
    );
    expect(result.text?.content).toEqual(manual.content);
    expect(tx.insert).toHaveBeenCalledOnce();
  });
  it('为画像只读取当前作品大纲版本的正式正文', async () => {
    const { queries } = setup([[current], [{ chapterNumber: 1, content }]]);
    await expect(
      chapterRepository.readCurrentBodies(projectId),
    ).resolves.toEqual([{ chapterNumber: 1, body: content.body }]);
    expect(compiled(queries[1].where.mock.calls[0][0]).params).toEqual([
      projectId,
      identity.outlineId,
      identity.outlineVersion,
    ]);
  });
  const revisionSource = {
    ...source,
    revision: {
      baseTextId: savedText.id,
      baseVersion: 1,
      instructions: '缩短开场对白',
    },
  };
  const revisionRun = { ...run, inputSnapshot: revisionSource };
  const saveRevision = (expectedVersion: number) =>
    chapterRepository.save(identity, {
      content,
      expectedVersion,
      source: { mode: 'generation', generationRunId: runId },
    });
  it('改稿采用时将来源绑定写入下一编辑版本', async () => {
    const { set } = setup(
      [
        [{ id: projectId }],
        [revisionRun],
        [row],
        [{ id: identity.outlineId, version: 1 }],
        [{ id: proposal.id }],
        [current],
      ],
      [{ ...row, version: 2, sourceSnapshot: revisionSource }],
    );
    await expect(saveRevision(1)).resolves.toMatchObject({
      text: { version: 2 },
    });
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ sourceSnapshot: revisionSource, version: 2 }),
    );
  });
  it('即使客户端提交最新版本，也不能用旧改稿覆盖更新后的原稿', async () => {
    const { tx } = setup([
      [{ id: projectId }],
      [revisionRun],
      [{ ...row, version: 2 }],
    ]);
    await expect(saveRevision(2)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('大纲换版后不能首次采用旧改稿', async () => {
    const { tx } = setup([
      [{ id: projectId }],
      [revisionRun],
      [row],
      [{ id: identity.outlineId, version: 2 }],
      [{ id: proposal.id }],
    ]);
    await expect(saveRevision(1)).rejects.toMatchObject({
      code: 'OUTLINE_VERSION_CHANGED',
    });
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('首次保存从成功记录恢复旧来源，大纲已更新也可保存至原命名空间', async () => {
    const { values, conflict } = setup(
      [
        [{ id: projectId }],
        [run],
        [{ id: identity.outlineId }],
        [{ id: proposal.id }],
        [{ ...current, outline: { ...outlineRow, version: 2 } }],
      ],
      [row],
    );
    const result = await chapterRepository.save(identity, {
      content,
      expectedVersion: null,
      source: { mode: 'generation', generationRunId: runId },
    });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceOutlineVersion: 1,
        chapterNumber: 1,
        sourceSnapshot: source,
        content,
      }),
    );
    expect(conflict).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      text: { version: 1, sourceOutlineVersion: 1 },
      status: { outlineOutdated: true, canGenerate: false },
    });
  });
  it('existing保存保留原来源和前文；SQL包含完整身份及编辑版本', async () => {
    const prior = makeSaved(2);
    const secondSource = {
      ...prior.sourceSnapshot,
      continuity: {
        mode: 'previous_saved' as const,
        previousChapterNumber: 1,
        previousTextId: savedText.id,
        previousTextVersion: 1,
        excerpt: savedText.content.body,
        truncated: false,
      },
    };
    const second = {
      ...prior,
      sourceSnapshot: secondSource,
      createdAt: date,
      updatedAt: date,
    };
    const secondIdentity = { ...identity, chapterNumber: 2 };
    const { set, updateWhere } = setup(
      [
        [{ id: projectId }],
        [second],
        [{ id: identity.outlineId }],
        [{ id: proposal.id }],
        [{ ...current, proposalVersion: 2 }],
        [{ id: savedText.id, version: 2 }],
      ],
      [{ ...second, version: 2 }],
    );
    const result = await chapterRepository.save(secondIdentity, {
      content: { title: '人工修改', body: '允许保存短稿' },
      expectedVersion: 1,
      source: { mode: 'existing' },
    });
    expect(set.mock.calls[0][0]).toMatchObject({
      sourceSnapshot: secondSource,
      version: 2,
    });
    const update = compiled(updateWhere.mock.calls[0][0]);
    expect(update.params).toEqual([projectId, identity.outlineId, 1, 2, 1]);
    for (const column of [
      'project_id',
      'source_outline_id',
      'source_outline_version',
      'chapter_number',
      'version',
    ])
      expect(update.sql).toContain(`"novel_chapter_texts"."${column}"`);
    expect(result.status).toMatchObject({
      proposalOutdated: true,
      continuityOutdated: true,
    });
  });
  it('旧候选不能保存到新版本同号章节，错误前不进行写入', async () => {
    const { tx } = setup([[{ id: projectId }], [run]]);
    await expect(
      chapterRepository.save(
        { ...identity, outlineVersion: 2 },
        {
          content,
          expectedVersion: null,
          source: { mode: 'generation', generationRunId: runId },
        },
      ),
    ).rejects.toMatchObject({ code: 'CHAPTER_SOURCE_INVALID' });
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.update).not.toHaveBeenCalled();
  });
  it.each([
    { ...run, projectId: 'aef2ec27-884f-4c3e-9059-81f77e889169' },
    { ...run, kind: 'novel_outline' },
    { ...run, status: 'failed' },
  ])('跨项目、错误kind或失败记录不能保存 %#', async (record) => {
    const { tx } = setup([[{ id: projectId }], [record]]);
    await expect(
      chapterRepository.save(identity, {
        content,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'CHAPTER_SOURCE_INVALID' });
    expect(tx.insert).not.toHaveBeenCalled();
  });
  it('来源大纲/提案仍需通过SQL确认属于项目', async () => {
    const { tx } = setup([
      [{ id: projectId }],
      [run],
      [],
      [{ id: proposal.id }],
    ]);
    await expect(
      chapterRepository.save(identity, {
        content,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'CHAPTER_SOURCE_INVALID' });
    expect(tx.insert).not.toHaveBeenCalled();
  });
  it('更新冲突只尝试一次，不更新项目时间', async () => {
    const { tx, updateWhere } = setup(
      [
        [{ id: projectId }],
        [row],
        [{ id: identity.outlineId }],
        [{ id: proposal.id }],
      ],
      [],
    );
    await expect(
      chapterRepository.save(identity, {
        content,
        expectedVersion: 1,
        source: { mode: 'existing' },
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
    expect(updateWhere).toHaveBeenCalledOnce();
    expect(tx.update).toHaveBeenCalledOnce();
  });
  it('首次唯一冲突不重试、不更新项目时间', async () => {
    const { tx, conflict } = setup(
      [
        [{ id: projectId }],
        [run],
        [{ id: identity.outlineId }],
        [{ id: proposal.id }],
      ],
      [],
    );
    await expect(
      chapterRepository.save(identity, {
        content,
        expectedVersion: null,
        source: { mode: 'generation', generationRunId: runId },
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(conflict).toHaveBeenCalledOnce();
    expect(tx.update).not.toHaveBeenCalled();
  });
  it('existing无正文时404，不能退化为首次新建', async () => {
    const { tx } = setup([[{ id: projectId }], []]);
    await expect(
      chapterRepository.save(identity, {
        content,
        expectedVersion: 1,
        source: { mode: 'existing' },
      }),
    ).rejects.toMatchObject({ code: 'CHAPTER_TEXT_NOT_FOUND' });
    expect(tx.insert).not.toHaveBeenCalled();
  });
  it('当前新版本同号章节无正文；旧版本正文保持可读和过时状态', async () => {
    const next = { ...current, outline: { ...outlineRow, version: 2 } };
    setup([[next], []]);
    await expect(
      chapterRepository.read({ ...identity, outlineVersion: 2 }),
    ).resolves.toMatchObject({ text: null, status: { canGenerate: true } });
    setup([[next], [row]]);
    await expect(chapterRepository.read(identity)).resolves.toMatchObject({
      text: { content },
      status: { canGenerate: false, outlineOutdated: true },
      requirementReferences: [],
    });
    expect(database.transaction).toHaveBeenLastCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  });
  it('补充要求引用来自当前大纲继承的人物和该章之前的章节大纲', async () => {
    setup([[{ ...current, proposalVersion: 2 }], [], []]);
    const result = await chapterRepository.read({
      ...identity,
      chapterNumber: 2,
    });
    expect(result.requirementReferences).toEqual([
      ...savedOutline.sourceProposalContent.characters.map(
        ({ name }) => `人物·${name}`,
      ),
      '设定·故事主题',
      '设定·全篇大纲',
      `大纲·第1章 ${savedOutline.content.chapters[0].title}`,
    ]);
  });
  it('历史空章节不被伪造；损坏快照是500，不是空正文或用户400', async () => {
    setup([[{ ...current, outline: { ...outlineRow, version: 2 } }], []]);
    await expect(chapterRepository.read(identity)).rejects.toMatchObject({
      code: 'CHAPTER_NOT_FOUND',
    });
    setup([[current], [{ ...row, sourceSnapshot: {} }]]);
    await expect(chapterRepository.read(identity)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
    });
  });
  it('读取前章包含同项目、同大纲及版本、上一章号的完整SQL条件', async () => {
    const { queries } = setup([[current], [row]]);
    const result = await chapterRepository.generationContext(
      { ...identity, chapterNumber: 2 },
      true,
    );
    expect(result.previous?.id).toBe(savedText.id);
    expect(compiled(queries[1].where.mock.calls[0][0]).params).toEqual([
      projectId,
      identity.outlineId,
      1,
      1,
    ]);
  });
  it('列表按完整身份分开当前与旧正文，不返回正文或完整快照', async () => {
    const listing = {
      id: row.id,
      projectId,
      sourceOutlineId: identity.outlineId,
      sourceOutlineVersion: 1,
      chapterNumber: 1,
      sourceProposalId: source.sourceProposalId,
      sourceProposalVersion: 1,
      sourceSnapshot: source,
      title: row.content.title,
      version: row.version,
    };
    setup([
      [{ ...current, outline: { ...outlineRow, version: 2 } }],
      [listing],
    ]);
    const result = await chapterRepository.list(projectId);
    expect(
      result.currentChapters.every(
        (chapter) =>
          chapter.identity.outlineVersion === 2 && chapter.textId === null,
      ),
    ).toBe(true);
    expect(result.oldGroups[0]).toMatchObject({
      outlineVersion: 1,
      chapters: [{ textId: row.id, status: { canGenerate: false } }],
    });
    expect(result.oldGroups[0].chapters[0]).not.toHaveProperty(
      'sourceSnapshot',
    );
    expect(JSON.stringify(result)).not.toContain(content.body.slice(0, 80));
  });
  it('新大纲减少章数，超出新章数的旧正文仍列出和可读取', async () => {
    const old = makeSaved(5);
    const oldRow = { ...old, createdAt: date, updatedAt: date };
    const newOutline = {
      ...outlineRow,
      version: 2,
      content: {
        ...outlineRow.content,
        chapters: outlineRow.content.chapters.slice(0, 3),
      },
      generationInput: { ...outlineRow.generationInput, chapterCount: 3 },
    };
    const latest = { ...current, outline: newOutline };
    setup([[latest], [{ ...old, title: old.content.title }]]);
    const list = await chapterRepository.list(projectId);
    expect(list.currentChapters).toHaveLength(3);
    expect(list.oldGroups[0].chapters[0].identity.chapterNumber).toBe(5);
    setup([[latest], [oldRow], []]);
    await expect(
      chapterRepository.read({ ...identity, chapterNumber: 5 }),
    ).resolves.toMatchObject({
      text: { chapterNumber: 5 },
      status: { canGenerate: false },
    });
  });
});
