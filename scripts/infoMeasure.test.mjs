// SMO-92 · Measuring with the info box (Glyphs Handbook 3.11.1).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  handleInfo, setHandleOffset, setHandleLength, twoPointDistance, selectedBounds, referencePoint, stepValue, pointKey,
} from "../src/lib/infoMeasure.ts";

const on = (x, y, kind = "line") => ({ x, y, kind, smooth: false });
const off = (x, y) => ({ x, y, kind: "offcurve", smooth: false });

// A stem 88 units wide (x 100 and 188), and a curve whose handles are 30-40-50 long.
const stem = { closed: true, nodes: [on(100, 0), on(188, 0), on(188, 700), on(100, 700)] };
const curve = { closed: false, nodes: [on(0, 0), off(30, 40), off(170, 40), on(200, 0, "curve")] };

test("two nodes selected: the distance between them", () => {
  const d = twoPointDistance([stem], new Set([pointKey(0, 0), pointKey(0, 1)]));
  assert.deepEqual(d, { dx: 88, dy: 0, distance: 88 });
  const diag = twoPointDistance([stem], new Set([pointKey(0, 0), pointKey(0, 2)]));
  assert.equal(Math.round(diag.distance * 100) / 100, 705.51);
  assert.equal(twoPointDistance([stem], new Set([pointKey(0, 0)])), null, "one point: no distance");
});

test("a handle's offset and length come from its own node", () => {
  assert.deepEqual(handleInfo(curve, 1), { owner: 0, dx: 30, dy: 40, length: 50 });
  // The second handle belongs to the end point.
  assert.deepEqual(handleInfo(curve, 2), { owner: 3, dx: -30, dy: 40, length: 50 });
  assert.equal(handleInfo(curve, 0), null, "an on-curve point has no handle info");
});

test("typing a length moves the handle along its direction", () => {
  const [p] = setHandleLength([curve], 0, 1, 100);
  assert.deepEqual([p.nodes[1].x, p.nodes[1].y], [60, 80]);
  assert.deepEqual(p.nodes[0], curve.nodes[0], "its node stays");
  const [q] = setHandleOffset([curve], 0, 2, -10, 0);
  assert.deepEqual([q.nodes[2].x, q.nodes[2].y], [190, 0]);
  const flat = { ...curve, nodes: [on(0, 0), off(0, 0), off(170, 40), on(200, 0, "curve")] };
  assert.equal(setHandleLength([flat], 0, 1, 50)[0], flat, "a zero-length handle has no direction");
});

test("X and Y of a selection refer to a chosen point of its box", () => {
  const b = selectedBounds([stem], new Set([pointKey(0, 0), pointKey(0, 2)]));
  assert.deepEqual(b, { minX: 100, minY: 0, maxX: 188, maxY: 700 });
  assert.deepEqual(referencePoint(b, 0), { x: 100, y: 700 }, "top left");
  assert.deepEqual(referencePoint(b, 4), { x: 144, y: 350 }, "centre");
  assert.deepEqual(referencePoint(b, 8), { x: 188, y: 0 }, "bottom right");
});

test("Up and Down step a field by 1, Shift by 10", () => {
  assert.equal(stepValue(88, "ArrowUp", false), 89);
  assert.equal(stepValue(88, "ArrowDown", true), 78);
  assert.equal(stepValue(88, "Enter", false), null);
});
