import test from "node:test";
import assert from "node:assert/strict";
import { attachCursive, cursiveReach } from "../src/lib/cursive.ts";

const glyph = (width, entry, exit, rtl = true) => ({ rtl, width, entry, exit });

test("each entry meets the exit before it, and the last glyph keeps the baseline", () => {
  const got = attachCursive([
    glyph(500, null, [40, 100]),
    glyph(400, [350, 20], [30, 60]),
    glyph(300, [280, 0], null),
  ]);
  assert.deepEqual(got, [
    { adv: 460, dx: -40, dy: -140 },
    { adv: 320, dx: -30, dy: -60 },
    { adv: 280, dx: 0, dy: 0 },
  ]);
  // Right to left: glyph 0's exit and glyph 1's entry land on the same spot.
  const x1 = got[2].adv, x0 = x1 + got[1].adv;
  assert.equal(x0 + got[0].dx + 40, x1 + got[1].dx + 350);
  assert.equal(got[0].dy + 100, got[1].dy + 20);
});

test("the reach covers the highest and lowest joined glyph", () => {
  const line = attachCursive([glyph(500, null, [40, 100]), glyph(400, [350, 20], null)]);
  assert.deepEqual(cursiveReach([line]), { rise: 0, drop: 80 });
  assert.deepEqual(cursiveReach([]), { rise: 0, drop: 0 });
});

test("left-to-right glyphs, gaps and missing anchors don't join", () => {
  const plain = { adv: 500, dx: 0, dy: 0 };
  assert.deepEqual(attachCursive([glyph(500, null, [40, 100], false), glyph(500, [350, 20], null, false)]), [plain, plain]);
  assert.deepEqual(attachCursive([glyph(500, null, [40, 100]), null, glyph(500, [350, 20], null)]), [plain, { adv: 0, dx: 0, dy: 0 }, plain]);
});
