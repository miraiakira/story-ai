const appearanceTerms =
  /脸型|圆脸|长脸|方脸|下巴|鹅蛋脸|发型|头发|短发|长发|刘海|侧分|光头|发辫|头顶|眼镜|镜框|眼眶|微笑|抿嘴|板着脸|眉头/g;

export function findPortraitPassages(
  chapters: ReadonlyArray<{ chapterNumber: number; body: string }>,
  name: string,
) {
  if (!name) return [];
  const candidates = chapters.flatMap(({ chapterNumber, body }) => {
    const passages = [];
    let start = body.indexOf(name);
    while (start !== -1) {
      const end = Math.min(body.length, start + name.length + 160);
      const text = body.slice(Math.max(0, start - 100), end).trim();
      passages.push({
        chapterNumber,
        start,
        text,
        cues: new Set(text.match(appearanceTerms)).size,
      });
      start = body.indexOf(name, end);
    }
    return passages;
  });
  return candidates
    .sort(
      (a, b) =>
        b.cues - a.cues ||
        a.chapterNumber - b.chapterNumber ||
        a.start - b.start,
    )
    .slice(0, 8)
    .sort((a, b) => a.chapterNumber - b.chapterNumber || a.start - b.start)
    .map(({ chapterNumber, text }) => ({ chapterNumber, text }));
}
