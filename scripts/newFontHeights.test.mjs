import { test } from "node:test";
import assert from "node:assert/strict";
import { moveHeight } from "../src/lib/newFontHeights.ts";

const metrics = { ascender: 800, capHeight: 700, xHeight: 500, descender: -200, italicAngle: 0 };

test("a dragged height stops at its neighbours and keeps whole units", () => {
  assert.equal(moveHeight(metrics, "capHeight", 900).capHeight, 800);
  assert.equal(moveHeight(metrics, "capHeight", 100).capHeight, 500);
  assert.equal(moveHeight(metrics, "xHeight", -40).xHeight, 1);
  assert.equal(moveHeight(metrics, "descender", 30).descender, 0);
  assert.equal(moveHeight(metrics, "ascender", 750.4).ascender, 750);
});

test("the other heights are left alone", () => {
  assert.deepEqual(moveHeight(metrics, "xHeight", 520), { ...metrics, xHeight: 520 });
});
