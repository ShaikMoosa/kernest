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

// SMO-44 · selection width/height, counts and arithmetic in fields.
import { scaleSelection, selectionCounts, evalField } from "../src/lib/infoMeasure.ts";

const box = { closed: true, nodes: [on(100, 0), on(300, 0), on(300, 100), on(100, 100)] };
const all = (p, pi = 0) => new Set(p.nodes.map((_, i) => pointKey(pi, i)));

test("typing a width scales the selection from the reference point", () => {
  const sel = all(box);
  const b = selectedBounds([box], sel);
  // W 300 with the left reference: minX stays 100, width becomes 300.
  const left = referencePoint(b, 3);
  const [p] = scaleSelection([box], sel, 300 / 200, 1, left);
  const nb = selectedBounds([p], sel);
  assert.equal(nb.minX, 100);
  assert.equal(nb.maxX - nb.minX, 300);
  assert.equal(nb.maxY - nb.minY, 100, "height unchanged");
  // From the right edge the right side stays.
  const [q] = scaleSelection([box], sel, 0.5, 1, referencePoint(b, 5));
  assert.deepEqual([selectedBounds([q], sel).minX, selectedBounds([q], sel).maxX], [200, 300]);
});

test("a selected node's handles scale with it", () => {
  const sel = new Set([pointKey(0, 0), pointKey(0, 3)]);
  const [p] = scaleSelection([curve], sel, 2, 1, { x: 0, y: 0 });
  assert.deepEqual([p.nodes[1].x, p.nodes[2].x, p.nodes[3].x], [60, 340, 400]);
});

test("counts: nodes, handles and paths", () => {
  const sel = new Set([...all(box), pointKey(1, 0), pointKey(1, 1)]);
  assert.deepEqual(selectionCounts([box, curve], sel), { nodes: 5, handles: 1, paths: 2 });
});

test("fields take arithmetic", () => {
  assert.equal(evalField("300", 200), 300);
  assert.equal(evalField("+10", 200), 210);
  assert.equal(evalField("*2", 200), 400);
  assert.equal(evalField("/4", 200), 50);
  assert.equal(evalField("-5", 200), -5, "a leading minus is a negative number");
  assert.equal(evalField("300+20", 0), 320);
  assert.equal(evalField("(1+2)*3", 0), 9);
  assert.equal(evalField("−12.5", 0), -12.5);
  assert.equal(evalField("abc", 0), null);
  assert.equal(evalField("2+", 0), null);
});
