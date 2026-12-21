import { describe, expect, it } from 'vitest';
import { findChapterMatches } from '../apps/web/src/features/chapters/chapter-text-search';

describe('章内查找', () => {
  it('使用文本框的字符偏移定位换行后的中文和标点', () => {
    expect(findChapterMatches('📝第一段·桥？\n\n第二段·桥？', '桥？')).toEqual([
      { start: 6, end: 8 },
      { start: 14, end: 16 },
    ]);
  });

  it('逐字匹配搜索内容并跳过已匹配的字符', () => {
    expect(findChapterMatches('aaaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(findChapterMatches('甲(乙).丙', '(乙).')).toEqual([
      { start: 1, end: 5 },
    ]);
  });

  it('空关键词或无匹配时返回空列表', () => {
    expect(findChapterMatches('正文', '')).toEqual([]);
    expect(findChapterMatches('正文', '缺字')).toEqual([]);
  });
});
