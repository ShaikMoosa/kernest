// SMO-90 · Width and Height properties: dragged box edges become smart axis values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxValue, boxPoint, showHandle } from "../src/lib/smartBox.ts";

// A Height 0–100 handle whose top edge runs from 300 to 700, with a pole at 50
// that is already 600 high (so the edge doesn't move linearly).
const samples = [[0, 300], [25, 450], [50, 600], [75, 650], [100, 700]];
const top = { axis: "Height", at: [125, 600], atMin: [125, 300], atMax: [125, 700], min: 0, max: 100, value: 50, edge: "top", samples };

test("a dragged edge reads its value off the samples", () => {
  assert.equal(boxValue(top, 600), 50);
  assert.equal(boxValue(top, 675), 87.5);
  assert.equal(boxValue(top, 9999), 100, "past the end: the axis maximum");
  assert.equal(boxValue(top, -50), 0, "below the start: the axis minimum");
});

test("the handle sits on its edge at a value", () => {
  assert.deepEqual(boxPoint(top, 50), [125, 600]);
  assert.deepEqual(boxPoint(top, 87.5), [125, 675]);
  const right = { ...top, axis: "Width", edge: "right", at: [400, 350] };
  assert.deepEqual(boxPoint(right, 25), [450, 350]);
});

test("box handles show only on a selected component with the bounding box on", () => {
  assert.equal(showHandle(top, true, true), true);
  assert.equal(showHandle(top, false, true), false);
  assert.equal(showHandle(top, true, false), false);
  const anchored = { ...top, edge: undefined, samples: undefined };
  assert.equal(showHandle(anchored, false, false), true, "anchor handles always show");
});
