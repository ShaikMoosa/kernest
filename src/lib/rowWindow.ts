/** Which rows of a long list of equal rows to draw: `first` up to, not including, `last`. */
export function rowWindow(count: number, rowHeight: number, scrollTop: number, height: number, spare = 8): { first: number; last: number } {
  const fits = Math.ceil(height / rowHeight) + 2 * spare;
  // A list just narrowed by a search may still report the old, longer scroll.
  const first = Math.max(0, Math.min(Math.floor(scrollTop / rowHeight) - spare, count - fits));
  return { first, last: Math.min(count, first + fits) };
}
