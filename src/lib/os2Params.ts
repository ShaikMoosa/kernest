/** Glyphs OS/2 and post custom parameters in Font Info (SMO-27), kept apart so they can be tested. */

/** The OS/2 and post parameters Kernest applies, with a starting value (SMO-27). */
export const OS2_PARAMS: readonly [name: string, value: string, label: string][] = [
  ["fsType", "()", "fsType: embedding (empty: installable)"],
  ["panose", "(2, 0, 5, 0, 0, 0, 0, 0, 0, 0)", "panose: 10 classification digits"],
  ["unicodeRanges", "(0)", "unicodeRanges: Unicode range bits"],
  ["codePageRanges", "(1252)", "codePageRanges: Windows code pages"],
  ["isFixedPitch", "1", "isFixedPitch: monospaced"],
  ["strikeoutSize", "50", "strikeoutSize"],
  ["strikeoutPosition", "300", "strikeoutPosition"],
  ["subscriptXSize", "650", "subscriptXSize"],
  ["subscriptYSize", "600", "subscriptYSize"],
  ["subscriptXOffset", "0", "subscriptXOffset"],
  ["subscriptYOffset", "75", "subscriptYOffset"],
  ["superscriptXSize", "650", "superscriptXSize"],
  ["superscriptYSize", "600", "superscriptYSize"],
  ["superscriptXOffset", "0", "superscriptXOffset"],
  ["superscriptYOffset", "350", "superscriptYOffset"],
];

/**
 * Code pages for a Chinese font (issue 236), each with Latin 1. Left to the glyphs, a
 * font with 央 and no Bopomofo is marked Traditional only, even when it is Simplified.
 */
export const CHINESE_CODE_PAGES: readonly [value: string, label: string][] = [
  ["(1252, 936)", "Simplified Chinese (936)"],
  ["(1252, 950)", "Traditional Chinese (950)"],
  ["(1252, 936, 950)", "Simplified and Traditional Chinese (936, 950)"],
];

/** `list` with the code pages set to `value`, in place of any it had. */
export function withCodePages<P extends { name: string; value: string }>(list: readonly P[], value: string) {
  return [...list.filter((p) => p.name !== "codePageRanges"), { name: "codePageRanges", value }];
}

/** fsType bits as Glyphs offers them; 1, 2 and 3 exclude each other. */
export const FS_TYPE_BITS: readonly [bit: number, label: string][] = [
  [1, "Restricted license embedding"],
  [2, "Preview & print"],
  [3, "Editable"],
  [8, "No subsetting"],
  [9, "Bitmap embedding only"],
];

/** The bit numbers in an fsType value such as `(2, 8)`. */
export function fsTypeBits(value: string): number[] {
  return value.replace(/[()"]/g, " ").split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isInteger);
}

/** fsType with `bit` switched on or off; turning on 1, 2 or 3 turns the other two off. */
export function toggleFsType(value: string, bit: number, on: boolean): string {
  let bits = fsTypeBits(value).filter((b) => b !== bit);
  if (on) {
    if (bit <= 3) bits = bits.filter((b) => b > 3);
    bits.push(bit);
  }
  bits.sort((a, b) => a - b);
  return `(${bits.join(", ")})`;
}

/** The embedding bit (1, 2 or 3) the font's fsType sets; 0 is installable. */
export function embedding(params: readonly { name: string; value: string; disabled?: boolean }[]): number {
  const p = params.find((x) => x.name === "fsType" && !x.disabled);
  return p ? fsTypeBits(p.value).find((b) => b >= 1 && b <= 3) ?? 0 : 0;
}

/** `params` with that embedding bit (0 for none), keeping fsType's other bits. */
export function withEmbedding<P extends { name: string; value: string; disabled?: boolean }>(params: readonly P[], bit: number): (P | { name: string; value: string; disabled: boolean })[] {
  const at = params.findIndex((x) => x.name === "fsType" && !x.disabled);
  const old = at < 0 ? "()" : params[at].value;
  const cleared = [1, 2, 3].reduce((v, b) => toggleFsType(v, b, false), old);
  const value = bit ? toggleFsType(cleared, bit, true) : cleared;
  if (value === "()") return params.filter((_, i) => i !== at);
  if (at < 0) return [...params, { name: "fsType", value, disabled: false }];
  return params.map((p, i) => (i === at ? { ...p, value } : p));
}
