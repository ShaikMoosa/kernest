/** The line of text an Edit View tab holds: where the other glyphs sit around the
 * one being edited, and which glyphs share its kerning groups (SMO-463). */

/** An item of the line, placed around the edited glyph in font units, y up. */
export interface LineGlyph {
  line: number;
  index: number;
  name: string;
  svg: string;
  x: number;
  y: number;
  width: number;
  lsb: number | null;
  rsb: number | null;
}

/** The glyph being edited and everything around it. */
export interface Placed {
  line: number;
  index: number;
  name: string;
  around: LineGlyph[];
}

export interface Spot { line: number; index: number }

type Item = { type: "glyph"; name: string; svg: string; width: number; lsb: number | null; rsb: number | null } | { type: "missing" };

/**
 * `rows` are the laid-out cells (glyph origins in pixels, y down) at `scale` pixels
 * a unit. Null when there is no glyph at `at`.
 */
export function placeAround(rows: { cells: { ox: number; oy: number }[] }[], lines: Item[][], at: Spot, scale: number): Placed | null {
  const current = lines[at.line]?.[at.index];
  const origin = rows[at.line]?.cells[at.index];
  if (current?.type !== "glyph" || !origin) return null;
  const around: LineGlyph[] = [];
  lines.forEach((items, line) => items.forEach((it, index) => {
    const cell = rows[line]?.cells[index];
    if (it.type !== "glyph" || !cell || (line === at.line && index === at.index)) return;
    around.push({ line, index, name: it.name, svg: it.svg, width: it.width, lsb: it.lsb, rsb: it.rsb, x: (cell.ox - origin.ox) / scale, y: (origin.oy - cell.oy) / scale });
  }));
  return { line: at.line, index: at.index, name: current.name, around };
}

/**
 * The other glyph at a point, outside the edited glyph's own box (which is `width`
 * wide): beside it in horizontal text, above or below it in vertical text.
 */
export function glyphUnder<G extends { x: number; y: number; width: number }>(around: G[], p: { x: number; y: number }, width: number, m: { ascender: number; descender: number }): G | undefined {
  const inside = (x: number, y: number, w: number) => p.x >= x && p.x < x + w && p.y >= y + m.descender && p.y < y + m.ascender;
  return inside(0, 0, width) ? undefined : around.find((g) => inside(g.x, g.y, g.width));
}

/** The letters a glyph's spacing is judged between, by its character: H and O
 * around Latin capitals, n and o around lowercase, zeros around figures. */
export function spacingControls(unicode: string | null): [string, string] | null {
  if (!unicode) return null;
  const c = String.fromCodePoint(parseInt(unicode, 16));
  if (/^[0-9]$/.test(c)) return ["zero", "zero"];
  if (!/\p{Script=Latin}/u.test(c)) return null;
  return /\p{Lu}/u.test(c) ? ["H", "O"] : /\p{Ll}/u.test(c) ? ["n", "o"] : null;
}

/** The text that puts one glyph on a line by itself. */
export const glyphText = (name: string) => `/${name} `;

/** A line holding these glyphs: by name, or typed where a glyph has a character. */
export const lineOfGlyphs = (names: string[], characters?: Map<string, string | null | undefined>) => names.map((name) => {
  const c = characters?.get(name);
  return c?.trim() && c !== "/" ? c : glyphText(name);
}).join("");

/** The other glyphs that kern like `name` on one side of a pair: on the left of it
 * they share a right group, on the right a left group. */
export function groupMates(glyphs: { name: string; leftGroup: string | null; rightGroup: string | null }[], name: string, side: "left" | "right", limit = 40): string[] {
  const key = side === "left" ? "rightGroup" : "leftGroup";
  const group = glyphs.find((g) => g.name === name)?.[key];
  if (!group) return [];
  return glyphs.filter((g) => g[key] === group && g.name !== name).slice(0, limit).map((g) => g.name);
}

/** The groups a pair is found by, in one direction: the first glyph's edge that
 * faces the second, and the other way round. */
export function pairGroups(
  direction: "ltr" | "rtl" | "vertical",
  first: { leftGroup: string | null; rightGroup: string | null; bottomGroup: string | null },
  second: { leftGroup: string | null; rightGroup: string | null; topGroup: string | null },
): [string | null, string | null] {
  if (direction === "rtl") return [first.leftGroup, second.rightGroup];
  if (direction === "vertical") return [first.bottomGroup, second.topGroup];
  return [first.rightGroup, second.leftGroup];
}
