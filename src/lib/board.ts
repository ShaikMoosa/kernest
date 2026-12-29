/** The rows of the Glyphs board (SMO-541): a heading for each group, then its cards. */

export type BoardRow<T> =
  | { kind: "heading"; group: string; glyphs: T[] }
  | { kind: "cards"; group: string; glyphs: T[] };

/** Glyphs in the order the board shows them: by group, `order` first, else as they come. */
export function boardGroups<T extends { category: string }>(glyphs: T[], order: readonly string[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const g of glyphs) {
    const list = groups.get(g.category);
    if (list) list.push(g);
    else groups.set(g.category, [g]);
  }
  const at = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length);
  return [...groups].sort((a, b) => at(a[0]) - at(b[0]));
}

/** Whether a card dragged onto another would be seen to move: both are in one
 *  group, and it isn't already just before it. `laidOut` is in the board's order. */
export function canDrop(laidOut: { name: string; category: string }[], drag: string, drop: string): boolean {
  const from = laidOut.findIndex((g) => g.name === drag);
  const to = laidOut.findIndex((g) => g.name === drop);
  return from >= 0 && to >= 0 && to !== from + 1 && laidOut[from].category === laidOut[to].category;
}

export function boardRows<T>(groups: [string, T[]][], columns: number): BoardRow<T>[] {
  const rows: BoardRow<T>[] = [];
  for (const [group, glyphs] of groups) {
    rows.push({ kind: "heading", group, glyphs });
    for (let i = 0; i < glyphs.length; i += columns) rows.push({ kind: "cards", group, glyphs: glyphs.slice(i, i + columns) });
  }
  return rows;
}

/** Which rows of unequal height to draw, and the space the others take above and below. */
export function visibleRows(heights: number[], top: number, height: number, spare = 400): { first: number; last: number; above: number; below: number } {
  const total = heights.reduce((a, b) => a + b, 0);
  // A list just narrowed by a search may still report the old, longer scroll.
  const from = Math.max(0, Math.min(top, total - height) - spare);
  const to = from + height + 2 * spare;
  let y = 0;
  let first = 0;
  while (first < heights.length && y + heights[first] <= from) y += heights[first++];
  const above = y;
  let last = first;
  while (last < heights.length && y < to) y += heights[last++];
  return { first, last, above, below: total - y };
}
