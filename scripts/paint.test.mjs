// SMO-538: changes to a colour layer's paint.
import test from "node:test";
import assert from "node:assert/strict";
import { addStop, reverseStops, switchPaint } from "../src/lib/paint.ts";

const solid = { type: "solid", color: 1, alpha: 0.5 };

test("a solid fill becomes a gradient from its colour to the next, and back", () => {
  const linear = switchPaint(solid, "linear", 600, 700, 3);
  assert.deepEqual([linear.start, linear.end], [[0, 700], [0, 0]]);
  assert.deepEqual(linear.stops, [{ offset: 0, color: 1, alpha: 0.5 }, { offset: 1, color: 2, alpha: 0.5 }]);
  const radial = switchPaint(linear, "radial", 600, 700, 3);
  assert.deepEqual([radial.center, radial.radius, radial.stops], [[300, 350], 350, linear.stops]);
  assert.deepEqual(switchPaint(radial, "solid", 600, 700, 3), solid);
});

test("a new stop goes in the widest gap, and reversing flips the order", () => {
  const paint = { type: "linear", start: [0, 0], end: [1, 0], stops: [{ offset: 0, color: 0, alpha: 1 }, { offset: 0.2, color: 1, alpha: 1 }, { offset: 1, color: 2, alpha: 1 }] };
  assert.deepEqual(addStop(paint).stops.at(-1), { offset: 0.6, color: 1, alpha: 1 });
  assert.deepEqual(reverseStops(paint).stops.map((s) => s.offset), [1, 0.8, 0]);
});
