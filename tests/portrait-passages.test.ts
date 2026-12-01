import { expect, it } from 'vitest';
import { findPortraitPassages } from '../apps/web/src/server/services/portrait-passages';

it('只保留提到目标人物的有限片段，优先保留带外貌线索的句子', () => {
  const chapters = [
    ...Array.from({ length: 10 }, (_, index) => ({
      chapterNumber: index + 1,
      body: '沈苇走向码头。' + '沉默。'.repeat(150),
    })),
    { chapterNumber: 11, body: '她推开门。沈苇留着短发，戴圆框眼镜。' },
    { chapterNumber: 12, body: '许沅是圆脸，梳长发。' },
  ];
  const passages = findPortraitPassages(chapters, '沈苇');
  expect(passages).toHaveLength(8);
  expect(passages.at(-1)).toMatchObject({
    chapterNumber: 11,
    text: expect.stringContaining('沈苇留着短发'),
  });
  expect(
    passages.every(({ text }) => text.includes('沈苇') && text.length <= 262),
  ).toBe(true);
  expect(findPortraitPassages(chapters, '不存在')).toEqual([]);
});
