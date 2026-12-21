type TextMatch = { start: number; end: number };

export function findChapterMatches(body: string, query: string): TextMatch[] {
  if (!query) return [];

  const matches: TextMatch[] = [];
  let start = body.indexOf(query);
  while (start !== -1) {
    const end = start + query.length;
    matches.push({ start, end });
    start = body.indexOf(query, end);
  }
  return matches;
}

export function revealChapterMatch(
  field: HTMLTextAreaElement,
  match: TextMatch,
) {
  const style = getComputedStyle(field);
  const mirror = field.ownerDocument.createElement('div');
  const marker = field.ownerDocument.createElement('span');
  marker.textContent = field.value.slice(match.start, match.end);
  // Measuring wrapped text keeps matches visible even when one paragraph spans several lines.
  Object.assign(mirror.style, {
    position: 'fixed',
    inset: '0 auto auto -10000px',
    visibility: 'hidden',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    width: `${field.clientWidth}px`,
    padding: style.padding,
    font: style.font,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    whiteSpace: 'pre-wrap',
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
    tabSize: style.tabSize,
  });
  mirror.setAttribute('aria-hidden', 'true');
  mirror.append(
    field.value.slice(0, match.start),
    marker,
    field.value.slice(match.end),
  );
  field.ownerDocument.body.append(mirror);
  const top = marker.offsetTop;
  mirror.remove();

  field.focus({ preventScroll: true });
  field.setSelectionRange(match.start, match.end);
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (
    top < field.scrollTop ||
    top + lineHeight > field.scrollTop + field.clientHeight
  )
    field.scrollTop = top - field.clientHeight / 3;
}
