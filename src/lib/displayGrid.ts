import type { GlyphDisplay } from "./backend";

/** A line of a grid or guide, in font units. */
export type GridLine = [x1: number, y1: number, x2: number, y2: number];

/** The inner lines of the CJK and Design grids, and the CJK guide squares, over the
 *  box from the descender to the ascender and across the advance width. */
export function gridLines(display: GlyphDisplay, width: number, ascender: number, descender: number): { grid: GridLine[]; guides: GridLine[] } {
  const height = ascender - descender;
  const grid: GridLine[] = [];
  for (const cells of [display.cjkGrid, display.designGrid]) {
    if (!cells) continue;
    const [columns, rows] = cells;
    for (let i = 1; i < columns; i++) grid.push([(width * i) / columns, descender, (width * i) / columns, ascender]);
    for (let i = 1; i < rows; i++) grid.push([0, descender + (height * i) / rows, width, descender + (height * i) / rows]);
  }
  const guides = (display.cjkGuides ?? []).flatMap((percent): GridLine[] => {
    const x = (width * percent) / 100, y = (height * percent) / 100;
    const left = x, right = width - x, bottom = descender + y, top = ascender - y;
    return [[left, bottom, right, bottom], [right, bottom, right, top], [right, top, left, top], [left, top, left, bottom]];
  });
  return { grid, guides };
}

/** The glyph names of an `Instance Preview` parameter as text to set, or null. */
export function instancePreviewText(params: { name: string; value: string; disabled?: boolean }[] | undefined): string | null {
  const value = params?.find((p) => p.name === "Instance Preview" && !p.disabled)?.value;
  const names = value?.split(/[\s,()"]+/).filter(Boolean);
  return names?.length ? `${names.map((n) => `/${n}`).join("")} ` : null;
}

/** The line drawn, snapped and aligned to as the x-height: the small cap or
 *  shoulder height where the glyph has one. */
export function xLineFor(display: { smallCapHeight?: number; shoulderHeight?: number } | undefined, xHeight: number): { kind: "xHeight" | "smallCap" | "shoulder"; y: number } {
  if (display?.smallCapHeight !== undefined) return { kind: "smallCap", y: display.smallCapHeight };
  if (display?.shoulderHeight !== undefined) return { kind: "shoulder", y: display.shoulderHeight };
  return { kind: "xHeight", y: xHeight };
}
