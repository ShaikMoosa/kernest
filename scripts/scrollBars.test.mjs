import test from "node:test";
import assert from "node:assert/strict";
import { boundsOf, scrollThumb } from "../src/lib/scrollBars.ts";

test("content that fits needs no bar", () => {
  assert.equal(scrollThumb(800, 100, 700), null);
});

test("the thumb shows which part of the content is in view", () => {
  // Content twice the view's length, scrolled to its middle.
  assert.deepEqual(scrollThumb(800, -400, 1200), { at: 0.25, size: 0.5, span: 1600 });
  // Panned past the content: the bar still reaches back to it.
  assert.deepEqual(scrollThumb(800, -1600, -800), { at: 2 / 3, size: 1 / 3, span: 2400 });
});

test("the bars reach the farthest point", () => {
  assert.deepEqual(boundsOf([{ x: 5, y: 1 }, { x: -20, y: 9 }, { x: 7, y: -3 }]), { left: -20, right: 7, top: -3, bottom: 9 });
});
