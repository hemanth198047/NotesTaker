export interface TextMatch { from: number; to: number }

/** All non-overlapping matches of `query` in `text`. Empty queries match nothing. Case-insensitive unless asked. */
export function findInText(text: string, query: string, caseSensitive = false): TextMatch[] {
  if (!query) return [];
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: TextMatch[] = [];
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) out.push({ from: i, to: i + needle.length });
  return out;
}

/** Wraps around: next(0, 3) = 1, next(2, 3) = 0. */
export const stepIndex = (current: number, count: number, dir: 1 | -1): number => (count === 0 ? -1 : (current + dir + count) % count);
