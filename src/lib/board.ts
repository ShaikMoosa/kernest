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

/** The order of the categories the board does not group by shape. */
export const CATEGORY_ORDER = ["Uppercase", "Lowercase", "Letter", "Number", "Punctuation", "Symbol", "Separator", "Mark", "Other"];

/** The groups the Glyphs drawing orders itself; the other groups keep the order given. */
const DRAWN: [string, string[]][] = [
  ["Straight capitals", ["E", "F", "H", "I", "L", "T"]],
  ["Round and diagonal", ["O", "A", "V", "C", "G", "S"]],
  ["Lowercase", ["n", "h", "m", "u", "r", "o"]],
];
/** These lead "More lowercase", in this order. */
const MORE_LOWER = ["l", "a", "e", "g", "s", "t"];
const named = new Set([...DRAWN.flatMap(([, names]) => names), ...MORE_LOWER]);

/** The board's groups: Latin letters by shape as drawn, everything else by category. */
export function shapeGroups<T extends { name: string; category: string }>(glyphs: readonly T[]): [string, T[]][] {
  const byName = new Map(glyphs.map((g) => [g.name, g]));
  const pick = (names: readonly string[]) => names.flatMap((n) => byName.get(n) ?? []);
  const taken = new Set(DRAWN.flatMap(([, names]) => names));
  const rest = glyphs.filter((g) => !taken.has(g.name));
  const capitals = rest.filter((g) => g.category === "Uppercase");
  const lowercase = [...pick(MORE_LOWER), ...rest.filter((g) => g.category === "Lowercase" && !MORE_LOWER.includes(g.name))];
  const others = rest.filter((g) => g.category !== "Uppercase" && g.category !== "Lowercase");
  const groups: [string, T[]][] = [
    ["Straight capitals", pick(DRAWN[0][1])],
    ["Round and diagonal", pick(DRAWN[1][1])],
    ["More capitals", capitals],
    ["Lowercase", pick(DRAWN[2][1])],
    ["More lowercase", lowercase],
    ...boardGroups(others, CATEGORY_ORDER),
  ];
  return groups.filter(([, list]) => list.length);
}

/** Whether a card dragged onto another would be seen to move: both are in one group,
 *  neither has its place set by the drawing, and it isn't already just before it. */
export function canDrop(groups: [string, { name: string }[]][], drag: string, drop: string): boolean {
  if (named.has(drag) || named.has(drop)) return false;
  return groups.some(([, list]) => {
    const from = list.findIndex((g) => g.name === drag);
    const to = list.findIndex((g) => g.name === drop);
    return from >= 0 && to >= 0 && from !== to && to !== from + 1;
  });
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

/** Both ends of every edge that is exactly upright, in an outline of M, L, C, Q and Z. */
export function stemDots(svg: string): [number, number][] {
  const dots = new Map<string, [number, number]>();
  let at: [number, number] = [0, 0], start: [number, number] = [0, 0];
  const edge = (to: [number, number]) => {
    if (to[0] === at[0] && to[1] !== at[1]) for (const p of [at, to]) dots.set(`${p[0]},${p[1]}`, p);
  };
  for (const [, command, rest] of svg.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    if (command === "Z") { edge(start); at = start; continue; }
    const n = rest.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
    const to: [number, number] = [n[n.length - 2], n[n.length - 1]];
    if (command === "L") edge(to);
    if (command === "M") start = to;
    at = to;
  }
  return [...dots.values()];
}
