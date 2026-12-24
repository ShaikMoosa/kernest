import { test } from "node:test";
import assert from "node:assert/strict";
import { ACROSS, DOWN, rasterize } from "../src/lib/ttRaster.ts";

// One pixel row of two pixels: the first third of the first pixel is inked, over
// the lower half of the row only.
const alpha = new Uint8Array(2 * ACROSS * DOWN);
for (let r = DOWN / 2; r < DOWN; r++) alpha[r * 2 * ACROSS] = 255;

test("grayscale averages the pixel, ClearType colours its thirds", () => {
  const gray = rasterize(alpha, 2, 1, "grayscale");
  assert.deepEqual(Array.from(gray.slice(0, 4)), [212, 212, 212, 255]);
  assert.deepEqual(Array.from(gray.slice(4, 8)), [255, 255, 255, 255]);
  const gdi = rasterize(alpha, 2, 1, "clearType");
  // The middle row is inked: red most, blue not at all.
  assert.ok(gdi[0] < gdi[2] && gdi[2] === 255, `${gdi}`);
  // DirectWrite smooths down too: half the ink of the one row GDI reads.
  const dw = rasterize(alpha, 2, 1, "directWrite");
  assert.ok(dw[0] > gdi[0] && dw[0] < 255, `${dw}`);
});
