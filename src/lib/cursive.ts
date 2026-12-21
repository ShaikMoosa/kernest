/** Cursive attachment as right-to-left text shows it (Handbook 3.5.4): each glyph's
 * `entry` meets the `exit` of the glyph before it. */

type Point = [number, number];
export interface Cursive { rtl: boolean; width: number; entry?: Point | null; exit?: Point | null }
/** A glyph's advance, and how far it is drawn from its place (y up), in font units. */
export interface Attached { adv: number; dx: number; dy: number }

/** How far joined glyphs are moved above and below the baseline, in font units, so
 * that a view can make room for them. */
export function cursiveReach(lines: Attached[][]): { rise: number; drop: number } {
  const all = lines.flat().map((a) => a.dy);
  return { rise: Math.max(0, ...all), drop: Math.max(0, ...all.map((dy) => -dy)) };
}

/** `line` is in logical order; `null` stands for what can't join (a missing glyph).
 * As in exported fonts, a chain's last glyph stays on the baseline and the ones
 * before it move up or down to meet it. */
export function attachCursive(line: (Cursive | null)[]): Attached[] {
  const out = line.map((g): Attached => ({ adv: g?.width ?? 0, dx: 0, dy: 0 }));
  for (let i = line.length - 2; i >= 0; i--) {
    const g = line[i], next = line[i + 1];
    if (!g?.rtl || !next?.rtl || !g.exit || !next.entry) continue;
    const [exitX, exitY] = g.exit, [entryX, entryY] = next.entry;
    // The next glyph, on the left, ends at its entry; this one starts at its exit.
    out[i + 1].adv -= next.width - entryX;
    out[i].adv -= exitX;
    out[i].dx = -exitX;
    out[i].dy = out[i + 1].dy + entryY - exitY;
  }
  return out;
}
