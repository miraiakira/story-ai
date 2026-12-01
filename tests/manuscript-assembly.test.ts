import { describe, expect, it } from 'vitest';
import {
  assembleManuscript,
  formatManuscriptText,
  sanitizeManuscriptFilename,
} from '../apps/web/src/server/services/manuscript-assembly';
import {
  parseManuscriptReference,
  resolveManuscriptSource,
} from '../apps/web/src/server/repositories/manuscript-source';
import {
  ManuscriptPathSchema,
  ManuscriptSnapshotSchema,
  canDownloadManuscript,
} from '../packages/ai/src/manuscript-schemas';
import {
  selection,
  readAt,
  manuscriptOutline,
  manuscriptText,
  manuscriptInput,
} from './manuscript-fixtures';

describe('整稿只读组装与TXT格式', () => {
  it('按数值章号排列，正文保持段落，不采用字符串排序', () => {
    const outline = manuscriptOutline(12);
    const texts = Array.from({ length: 12 }, (_, index) =>
      manuscriptText(12 - index, outline),
    );
    const snapshot = assembleManuscript({
      ...manuscriptInput(),
      currentOutline: outline,
      texts,
    });
    expect(snapshot.chapters.map((chapter) => chapter.chapterNumber)).toEqual(
      Array.from({ length: 12 }, (_, index) => index + 1),
    );
    expect(snapshot.exportText.indexOf('第2章 人工正文标题2')).toBeLessThan(
      snapshot.exportText.indexOf('第10章 人工正文标题10'),
    );
    expect(snapshot.chapters[0].text?.body).toBe(
      '第1章第一段。\n\n第1章第二段。',
    );
    expect(snapshot.isComplete).toBe(true);
  });
  it('缺章只占位，正文标题和缺章大纲标题分别取正确来源', () => {
    const snapshot = assembleManuscript(manuscriptInput());
    expect(snapshot).toMatchObject({
      totalChapters: 3,
      savedChapters: 2,
      missingChapterNumbers: [2],
      isComplete: false,
    });
    expect(snapshot.chapters[1].text).toBeNull();
    expect(snapshot.exportText).toContain(
      `第2章 ${snapshot.chapters[1].outlineTitle}\n\n【本章尚无已保存正文】`,
    );
    expect(snapshot.exportText).toContain('第1章 人工正文标题1');
    expect(snapshot.exportFilename).toContain('部分稿');
  });
  it('主标题属于所选大纲，项目标题单列，统计只计正文body', () => {
    const snapshot = assembleManuscript(manuscriptInput());
    expect(snapshot.manuscriptTitle).toBe('所选版本的小说标题');
    expect(snapshot.projectTitle).toBe('当前作品项目标题');
    expect(snapshot.exportText).toMatch(
      /^所选版本的小说标题\n作品项目：当前作品项目标题\n/,
    );
    expect(snapshot.exportText).toContain(`${selection.outlineId} / v1`);
    expect(snapshot.exportText).toContain(readAt);
    expect(snapshot.totalBodyCharacters).toBe(
      manuscriptInput().texts.reduce(
        (count, text) => count + text.content.body.length,
        0,
      ),
    );
  });
  it('同一输入与readAt导出一致，后续修改输入记录不改变已加载快照', () => {
    const input = manuscriptInput();
    const snapshot = assembleManuscript(input);
    expect(assembleManuscript(input)).toEqual(snapshot);
    expect(formatManuscriptText(snapshot)).toBe(snapshot.exportText);
    input.texts[0].content.body = '另一个标签页后来保存的新内容';
    input.texts[0].version = 2;
    expect(snapshot.chapters[0].text?.version).toBe(1);
    expect(snapshot.exportText).not.toContain('后来保存的新内容');
    expect(assembleManuscript(input).chapters[0].text?.version).toBe(2);
  });
  it('CRLF与单CR统一LF，内部段落和文本保留', () => {
    const snapshot = assembleManuscript({
      ...manuscriptInput(),
      texts: [manuscriptText(1, manuscriptOutline(), '甲\r\n\r\n乙\r丙')],
    });
    expect(snapshot.chapters[0].text?.body).toBe('甲\n\n乙\n丙');
    expect(snapshot.exportText).not.toContain('\r');
  });
  it('旧版本从对应快照恢复标题和章数，不用新大纲标题或补章', () => {
    const old = manuscriptOutline(5, 1, '旧稿书名');
    const snapshot = assembleManuscript({
      ...manuscriptInput(),
      currentOutline: manuscriptOutline(3, 2, '新稿书名'),
      texts: [manuscriptText(1, old), manuscriptText(5, old)],
    });
    expect(snapshot).toMatchObject({
      manuscriptTitle: '旧稿书名',
      totalChapters: 5,
      savedChapters: 2,
      missingChapterNumbers: [2, 3, 4],
      outlineOutdated: true,
    });
    expect(snapshot.chapters[4].text?.title).toBe('人工正文标题5');
    expect(snapshot.exportText).toContain('旧大纲');
  });
  it('当前大纲无正文可看空清单但不能下载；不存在的旧版本404', () => {
    const empty = assembleManuscript({ ...manuscriptInput(), texts: [] });
    expect(empty.savedChapters).toBe(0);
    expect(empty.missingChapterNumbers).toEqual([1, 2, 3]);
    expect(canDownloadManuscript(empty, true, true)).toBe(false);
    expect(() =>
      assembleManuscript({
        ...manuscriptInput(),
        currentOutline: manuscriptOutline(3, 2),
        texts: [],
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'MANUSCRIPT_VERSION_NOT_FOUND',
        status: 404,
      }),
    );
  });
  it.each(['outline', 'proposal'])(
    '同一旧版本%s快照矛盾时拒绝，不选择第一份',
    (field) => {
      const first = manuscriptText(1);
      const second = structuredClone(manuscriptText(3));
      if (field === 'outline')
        second.sourceSnapshot.sourceOutlineContent.title = '矛盾的旧书名';
      else second.sourceSnapshot.sourceProposalContent.theme = '矛盾的主题';
      expect(() =>
        assembleManuscript({
          ...manuscriptInput(),
          currentOutline: manuscriptOutline(3, 2),
          texts: [first, second],
        }),
      ).toThrow(
        expect.objectContaining({
          code: 'MANUSCRIPT_SOURCE_INCONSISTENT',
          status: 500,
        }),
      );
    },
  );
  it('对象键顺序不同不误判；不同章的前文和本次参数可以不同', () => {
    const reverse = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reverse)
        : value !== null && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value)
                .reverse()
                .map(([key, child]) => [key, reverse(child)]),
            )
          : value;
    const second = manuscriptText(3);
    second.sourceSnapshot.generationInput = {
      targetCharacters: 2500,
      additionalRequirements: '该章独立的补充要求',
    };
    const result = assembleManuscript({
      ...manuscriptInput(),
      currentOutline: manuscriptOutline(3, 2),
      texts: [manuscriptText(1), reverse(second) as typeof second],
    });
    expect(result.savedChapters).toBe(2);
  });
  it('混入其他项目或大纲版本的同号章必须拒绝，不能用来补缺', () => {
    const other = manuscriptText(2, manuscriptOutline(3, 2));
    expect(() =>
      assembleManuscript({
        ...manuscriptInput(),
        texts: [manuscriptText(1), other],
      }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL_ERROR' }));
    const foreign = manuscriptText(3);
    foreign.projectId = 'aef2ec27-884f-4c3e-9059-81f77e889169';
    foreign.sourceSnapshot.projectId = foreign.projectId;
    expect(() =>
      assembleManuscript({ ...manuscriptInput(), texts: [foreign] }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL_ERROR' }));
  });
  it('来源或正文损坏不降级为缺章，统计伪造也被Schema拒绝', () => {
    const broken = manuscriptText(3);
    broken.content.body = ' ';
    expect(() =>
      assembleManuscript({ ...manuscriptInput(), texts: [broken] }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL_ERROR', status: 500 }));
    const snapshot = assembleManuscript(manuscriptInput());
    expect(
      ManuscriptSnapshotSchema.safeParse({
        ...snapshot,
        savedChapters: 3,
        isComplete: true,
      }).success,
    ).toBe(false);
    expect(
      ManuscriptSnapshotSchema.safeParse({
        ...snapshot,
        totalBodyCharacters: 0,
      }).success,
    ).toBe(false);
    expect(() =>
      parseManuscriptReference({ ...manuscriptText(1), sourceSnapshot: {} }),
    ).toThrow(expect.objectContaining({ code: 'INTERNAL_ERROR' }));
  });
  it('提案和前文版本更新分别警告，完整稿也保留TXT警告', () => {
    const first = manuscriptText(1);
    first.version = 2;
    const second = manuscriptText(2);
    second.sourceSnapshot.continuity = {
      mode: 'previous_saved',
      previousChapterNumber: 1,
      previousTextId: first.id,
      previousTextVersion: 1,
      excerpt: first.content.body,
      truncated: false,
    };
    const result = assembleManuscript({
      ...manuscriptInput(),
      currentProposalVersion: 2,
      texts: [first, second, manuscriptText(3)],
    });
    expect(result.isComplete).toBe(true);
    expect(result.proposalOutdatedChapterNumbers).toEqual([1, 2, 3]);
    expect(result.continuityOutdatedChapterNumbers).toEqual([2]);
    expect(result.exportText).toContain('提案来源已更新');
    expect(result.exportText).toContain('上一章正文已更新');
    expect(canDownloadManuscript(result, false, false)).toBe(false);
    expect(canDownloadManuscript(result, false, true)).toBe(true);
  });
  it('部分稿和来源警告需分别确认，空快照不能下载', () => {
    const partial = assembleManuscript({
      ...manuscriptInput(),
      currentOutline: manuscriptOutline(3, 2),
    });
    expect(canDownloadManuscript(partial, false, true)).toBe(false);
    expect(canDownloadManuscript(partial, true, false)).toBe(false);
    expect(canDownloadManuscript(partial, true, true)).toBe(true);
    expect(canDownloadManuscript(null, true, true)).toBe(false);
  });
  it.each([
    '../坏\\路径:书名?*"<>|\n',
    '\u0000\u0001\u007f',
    '   ...   ',
    'CON',
    '中文'.repeat(100),
  ])('文件名安全清理：%s', (title) => {
    const name = sanitizeManuscriptFilename(title, 3, false);
    expect(name).not.toMatch(/[\\/:*?"<>|\p{Cc}\p{Cf}]/u);
    expect(name).toMatch(/-大纲v3-部分稿\.txt$/);
    expect(name.length).toBeLessThan(200);
  });
  it('沿用严格路径版本规则，不接受小数/指数/前导零', () => {
    for (const outlineVersion of ['01', '1e2', '1.5', '0', '2147483647'])
      expect(
        ManuscriptPathSchema.safeParse({ ...selection, outlineVersion })
          .success,
      ).toBe(false);
    expect(
      ManuscriptPathSchema.parse({ ...selection, outlineVersion: '1' }),
    ).toEqual(selection);
  });
  it('当前同身份正文快照与当前大纲不一致时也拒绝', () => {
    const text = manuscriptText(1);
    text.sourceSnapshot.sourceOutlineContent.title = '相同版本却不同书名';
    const reference = parseManuscriptReference(text);
    expect(() =>
      resolveManuscriptSource(selection, manuscriptOutline(), [reference]),
    ).toThrow(
      expect.objectContaining({ code: 'MANUSCRIPT_SOURCE_INCONSISTENT' }),
    );
  });
});
