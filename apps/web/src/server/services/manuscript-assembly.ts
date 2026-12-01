import {
  ManuscriptSnapshotSchema,
  type ManuscriptSnapshot,
  type ManuscriptSelection,
  type ManuscriptChapter,
} from '@storyforge/ai/manuscript-schemas';
import type { SavedOutline } from '@storyforge/ai/outline-schemas';
import type { SavedChapterText } from '@storyforge/ai/chapter-schemas';
import { AppError } from './errors';
import { parseStoredChapter } from '../repositories/chapter-source';
import {
  parseManuscriptReference,
  resolveManuscriptSource,
} from '../repositories/manuscript-source';

export function sanitizeManuscriptFilename(
  title: string,
  outlineVersion: number,
  isComplete: boolean,
) {
  let cleaned = title
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
    .replace(/^\.+|[.\s]+$/g, '');
  cleaned = Array.from(cleaned)
    .slice(0, 60)
    .join('')
    .replace(/[.\s]+$/g, '');
  if (!cleaned) cleaned = '小说整稿';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned))
    cleaned = `小说-${cleaned}`;
  return `${cleaned}-大纲v${outlineVersion}${isComplete ? '' : '-部分稿'}.txt`;
}
type TextInput = Omit<ManuscriptSnapshot, 'exportFilename' | 'exportText'>;
const chapterNumbers = (numbers: number[]) =>
  numbers.map((number) => `第${number}章`).join('、');
export function formatManuscriptText(snapshot: TextInput) {
  const lines = [
    snapshot.manuscriptTitle,
    `作品项目：${snapshot.projectTitle}`,
    `来源大纲：${snapshot.selection.outlineId} / v${snapshot.selection.outlineVersion}`,
    `阅读快照时间：${snapshot.readAt}`,
    `已保存章节：${snapshot.savedChapters}/${snapshot.totalChapters}（${snapshot.isComplete ? '章节齐全稿' : '部分稿'}）`,
    `正文总字符数：${snapshot.totalBodyCharacters}`,
  ];
  if (!snapshot.isComplete)
    lines.push(
      `缺章：${chapterNumbers(snapshot.missingChapterNumbers)}；文件包含缺章标记，不是完整小说。`,
    );
  if (snapshot.outlineOutdated)
    lines.push(
      '来源警告：旧大纲来源，所选版本已不是当前正式大纲，正文保持原来源。',
    );
  if (snapshot.proposalOutdatedChapterNumbers.length)
    lines.push(
      `来源警告：${chapterNumbers(snapshot.proposalOutdatedChapterNumbers)}的提案来源已更新。`,
    );
  if (snapshot.continuityOutdatedChapterNumbers.length)
    lines.push(
      `来源警告：${chapterNumbers(snapshot.continuityOutdatedChapterNumbers)}采用的上一章正文已更新。`,
    );
  lines.push(
    '说明：章节齐全不代表文学质量或剧情连续性通过审核；本文件仅对应以上阅读快照。',
  );
  for (const chapter of snapshot.chapters) {
    lines.push(
      '',
      `第${chapter.chapterNumber}章 ${chapter.text?.title ?? chapter.outlineTitle}`,
      '',
      chapter.text?.body ?? '【本章尚无已保存正文】',
      '',
    );
  }
  return `${lines.join('\n').replace(/\r\n?/g, '\n').trimEnd()}\n`;
}
export function assembleManuscript(input: {
  selection: ManuscriptSelection;
  projectTitle: string;
  currentOutline: SavedOutline | null;
  currentProposalId: string | null;
  currentProposalVersion: number | null;
  texts: SavedChapterText[];
  readAt: string;
}): ManuscriptSnapshot {
  const texts = input.texts.map((raw) => {
    const text = parseStoredChapter(raw);
    return {
      ...text,
      content: {
        ...text.content,
        body: text.content.body.replace(/\r\n?/g, '\n'),
      },
    };
  });
  const references = texts.map(parseManuscriptReference);
  const source = resolveManuscriptSource(
    input.selection,
    input.currentOutline,
    references,
  );
  const byNumber = new Map(texts.map((text) => [text.chapterNumber, text]));
  const chapters: ManuscriptChapter[] = [...source.content.chapters]
    .sort((a, b) => a.chapterNumber - b.chapterNumber)
    .map((plan) => {
      const text = byNumber.get(plan.chapterNumber);
      if (!text)
        return {
          chapterNumber: plan.chapterNumber,
          outlineTitle: plan.title,
          text: null,
        };
      const previous = byNumber.get(plan.chapterNumber - 1);
      const continuity = text.sourceSnapshot.continuity;
      return {
        chapterNumber: plan.chapterNumber,
        outlineTitle: plan.title,
        text: {
          id: text.id,
          version: text.version,
          title: text.content.title,
          body: text.content.body,
          updatedAt: text.updatedAt,
          proposalOutdated:
            text.sourceProposalId !== input.currentProposalId ||
            text.sourceProposalVersion !== input.currentProposalVersion,
          continuityOutdated:
            continuity.mode === 'previous_saved' &&
            (previous?.id !== continuity.previousTextId ||
              previous?.version !== continuity.previousTextVersion),
        },
      };
    });
  const missingChapterNumbers = chapters
    .filter((chapter) => chapter.text === null)
    .map((chapter) => chapter.chapterNumber);
  const snapshot: TextInput = {
    selection: input.selection,
    projectTitle: input.projectTitle,
    manuscriptTitle: source.content.title,
    readAt: input.readAt,
    currentOutlineId: input.currentOutline?.id ?? null,
    currentOutlineVersion: input.currentOutline?.version ?? null,
    outlineOutdated:
      input.currentOutline === null ||
      input.currentOutline.id !== input.selection.outlineId ||
      input.currentOutline.version !== input.selection.outlineVersion,
    totalChapters: chapters.length,
    savedChapters: chapters.length - missingChapterNumbers.length,
    missingChapterNumbers,
    isComplete: missingChapterNumbers.length === 0,
    totalBodyCharacters: chapters.reduce(
      (total, chapter) => total + (chapter.text?.body.length ?? 0),
      0,
    ),
    chapters,
    proposalOutdatedChapterNumbers: chapters
      .filter((chapter) => chapter.text?.proposalOutdated)
      .map((chapter) => chapter.chapterNumber),
    continuityOutdatedChapterNumbers: chapters
      .filter((chapter) => chapter.text?.continuityOutdated)
      .map((chapter) => chapter.chapterNumber),
  };
  const result = ManuscriptSnapshotSchema.safeParse({
    ...snapshot,
    exportFilename: sanitizeManuscriptFilename(
      snapshot.manuscriptTitle,
      input.selection.outlineVersion,
      snapshot.isComplete,
    ),
    exportText: formatManuscriptText(snapshot),
  });
  if (!result.success)
    throw new AppError('INTERNAL_ERROR', '整稿汇总或统计数据格式异常', 500);
  return result.data;
}
