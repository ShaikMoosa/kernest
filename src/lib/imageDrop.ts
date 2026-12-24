/**
 * Images dropped on the Font View (SMO-58): which glyph each file goes to.
 *
 * A file whose name without its extension is a glyph name goes to that glyph
 * (`a.png` → `a`, `a.ss01.png` → `a.ss01`). A single file that matches no glyph goes
 * to the cell it was dropped on. The rest are listed as unmatched.
 */

/** Picture file types: the drop is treated as images rather than fonts to open. */
const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|tiff?|psd|webp|heic|avif)$/i;

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.test(path);
}

/** Vector files whose outlines can be imported into glyphs (SMO-66). */
const VECTOR_EXT = /\.(svg|pdf|eps)$/i;

/** True when every dropped path is an SVG, PDF or EPS file. */
export function isVectorDrop(paths: string[]): boolean {
  return paths.length > 0 && paths.every((p) => VECTOR_EXT.test(p));
}

/** True when every dropped path is a picture (a mixed drop is opened as before). */
export function isImageDrop(paths: string[]): boolean {
  return paths.length > 0 && paths.every(isImagePath);
}

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The file name without its last extension. */
export function fileStem(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function imageDropPlan(paths: string[], glyphNames: Iterable<string>, target: string | null): { drops: { glyph: string; file: string }[]; unmatched: string[] } {
  const names = new Set(glyphNames);
  const drops: { glyph: string; file: string }[] = [];
  const rest: string[] = [];
  for (const file of paths) {
    const stem = fileStem(file);
    if (names.has(stem)) drops.push({ glyph: stem, file });
    else rest.push(file);
  }
  if (rest.length === 1 && target !== null && names.has(target)) {
    drops.push({ glyph: target, file: rest[0] });
    return { drops, unmatched: [] };
  }
  return { drops, unmatched: rest };
}
