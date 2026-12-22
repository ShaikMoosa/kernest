import { backend, type ClipGlyph } from "./backend";

// Whole-glyph clipboard shared by Font View and the Edit menu; mirrored to the
// system clipboard as JSON so copies survive between windows and fonts.
const GLYPH_MARK = "kernest-glyphs/1";
export interface GlyphClip {
  glyphs: ClipGlyph[];
  /** Glyphs the copied ones use as components, so they link up in another font. */
  bases: ClipGlyph[];
}
let inApp: GlyphClip | null = null;

export async function copyGlyphsToClipboard(names: string[]): Promise<number> {
  const [glyphs, bases] = await Promise.all([backend.copyGlyphs(names), backend.componentBases(names)]);
  inApp = { glyphs, bases };
  const text = JSON.stringify({ format: GLYPH_MARK, glyphs, bases });
  await backend.setGlyphClipboard(text);
  // For pasting outside Kernest; reading it back would make Windows ask first.
  navigator.clipboard?.writeText(text).catch(() => {});
  return glyphs.length;
}

function parse(text: string | null): GlyphClip | null {
  try {
    const data = JSON.parse(text ?? "null");
    if (data?.format === GLYPH_MARK && Array.isArray(data.glyphs) && data.glyphs.length > 0) return { glyphs: data.glyphs, bases: Array.isArray(data.bases) ? data.bases : [] };
  } catch {
    // Not our data.
  }
  return null;
}

export async function readGlyphClipboard(): Promise<GlyphClip | null> {
  // The app's own copy first; the system clipboard only when nothing was copied here.
  const own = parse(await backend.glyphClipboard().catch(() => null)) ?? inApp;
  if (own) return own;
  return parse(await navigator.clipboard?.readText().catch(() => null) ?? null);
}
