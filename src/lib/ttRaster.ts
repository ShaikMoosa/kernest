// SMO-499 · How a hinted glyph looks at a size: one pixel row or column is worked
// out from coverage sampled three times across it. No DOM, so Node tests can load it.

import type { TtIntent } from "./backend";

/** Samples per pixel across, and down (GDI ClearType reads only the middle row). */
export const ACROSS = 3;
export const DOWN = 4;

/**
 * Black text on white as RGBA pixels, `width` × `height`, from the coverage (0–255)
 * of a `width * ACROSS` × `height * DOWN` drawing:
 * - grayscale: the whole pixel's coverage;
 * - ClearType (GDI): a colour per third, filtered, sampled at the middle row;
 * - DirectWrite: the same across, smoothed down too.
 */
export function rasterize(alpha: Uint8Array | Uint8ClampedArray, width: number, height: number, intent: TtIntent): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const w = width * ACROSS;
  const rows = intent === "clearType" ? [DOWN / 2] : Array.from({ length: DOWN }, (_, i) => i);
  for (let y = 0; y < height; y++) {
    const line = Array.from({ length: w }, (_, x) => rows.reduce((sum, r) => sum + alpha[(y * DOWN + r) * w + x], 0) / rows.length);
    const at = (x: number) => line[x] ?? 0;
    for (let x = 0; x < width; x++) {
      const first = x * ACROSS;
      // Each colour takes its own third and its neighbours, which tames fringes.
      const part = (i: number) => (at(first + i - 1) + at(first + i) + at(first + i + 1)) / 3;
      const gray = (at(first) + at(first + 1) + at(first + 2)) / 3;
      const p = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) out[p + c] = 255 - (intent === "grayscale" ? gray : part(c));
      out[p + 3] = 255;
    }
  }
  return out;
}
