// Find and replace in the Text Preview window: plain text, or a regular expression
// for patterns such as spaces (`\s`) or digits (`\d`).

export interface FindOptions { matchCase: boolean; regex: boolean }

/** The search as a global expression, or `null` when empty or not a valid pattern. */
export function findPattern(query: string, o: FindOptions): RegExp | null {
  if (!query) return null;
  try {
    const source = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(source, o.matchCase ? "gu" : "giu");
  } catch {
    return null;
  }
}

/** Every match as `[start, end]`; matches of nothing are left out. */
export function findAll(text: string, query: string, o: FindOptions): [number, number][] {
  const re = findPattern(query, o);
  if (!re) return [];
  return [...text.matchAll(re)].filter((m) => m[0]).map((m) => [m.index, m.index + m[0].length]);
}

/** The first match at or after `from`, wrapping to the start. */
export function findNext(text: string, query: string, o: FindOptions, from: number): [number, number] | null {
  const all = findAll(text, query, o);
  return all.find(([start]) => start >= from) ?? all[0] ?? null;
}

/** The match starting at `from` replaced; patterns still see the text around it. */
export function replaceAt(text: string, query: string, by: string, o: FindOptions, from: number): string {
  const all = findPattern(query, o);
  if (!all) return text;
  const re = new RegExp(all.source, all.flags.replace("g", "y"));
  re.lastIndex = from;
  return o.regex ? text.replace(re, by) : text.replace(re, () => by);
}

/** Every match replaced. With a regular expression, `$1` in the replacement is the
 * first group; otherwise the replacement is taken as typed. */
export function replaceAll(text: string, query: string, by: string, o: FindOptions): string {
  const re = findPattern(query, o);
  if (!re) return text;
  return o.regex ? text.replace(re, by) : text.replace(re, () => by);
}
