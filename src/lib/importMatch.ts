// The Import page's matching of files to glyphs, and the height each drawing is
// fitted between (SMO-542).

import type { GlyphSummary, Metrics } from "./backend";

export type Fit = "height" | "keep" | "em";
export type HeightName = "Cap height" | "x-height" | "Ascender" | "Ascender to descender" | "x-height to descender";

/** The file name without its folder or last ending. */
const fileStem = (path: string) => path.replace(/^.*[\\/]/, "").replace(/(.)\.[^.]*$/, "$1");

/** The glyph a file's name points at: its name, or the one character it stands for. */
export function matchGlyph(path: string, glyphs: Pick<GlyphSummary, "name" | "character">[]): string {
  const stem = fileStem(path);
  return (glyphs.find((g) => g.name === stem) ?? glyphs.find((g) => g.character === stem))?.name ?? stem;
}

/** Whether a glyph the font lacks could be added under this name. */
export const addable = (name: string) => /^[A-Za-z][A-Za-z0-9._-]*$/.test(name);

/** The bottom and top a letter's drawing fills. */
export function letterBox(character: string, metrics: Metrics): { name: HeightName; fit: [number, number] } {
  const { ascender, capHeight, xHeight, descender } = metrics;
  if (character.length === 1) {
    if ("acemnorsuvwxz".includes(character)) return { name: "x-height", fit: [0, xHeight] };
    if ("bdfhklß".includes(character)) return { name: "Ascender", fit: [0, ascender] };
    if ("gpqy".includes(character)) return { name: "x-height to descender", fit: [descender, xHeight] };
    if (character === "j") return { name: "Ascender to descender", fit: [descender, ascender] };
  }
  return { name: "Cap height", fit: [0, capHeight] };
}

export function fitFor(fit: Fit, character: string, metrics: Metrics, unitsPerEm: number): [number, number] | null {
  if (fit === "keep") return null;
  if (fit === "em") return [metrics.descender, metrics.descender + unitsPerEm];
  return letterBox(character, metrics).fit;
}

export type ImportKind = "font" | "drawings" | "pictures" | "metrics" | "features" | "folder";

/** What a dropped or chosen file is, by its ending. */
export function kindOf(path: string): Exclude<ImportKind, "folder"> {
  if (/\.(svg|pdf|eps)$/i.test(path)) return "drawings";
  if (/\.(png|jpe?g|gif)$/i.test(path)) return "pictures";
  if (/\.(kmetrics|afm)$/i.test(path)) return "metrics";
  if (/\.fea$/i.test(path)) return "features";
  return "font";
}
