// Run with: node scripts/pathGestures.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentMatrix, componentParts, endNear, featureT, insertOnSegment, joinEnds, mirrorHandle, nudgeProportional, openAt } from "../src/lib/pathGestures.ts";

const line = (x, y) => ({ x, y, kind: "line", smooth: false });
const off = (x, y) => ({ x, y, kind: "offcurve", smooth: false });
const curve = (x, y, smooth = false) => ({ x, y, kind: "curve", smooth });
const square = () => [{ closed: true, nodes: [line(0, 0), line(100, 0), line(100, 100), line(0, 100)] }];

test("a node goes on a line where asked", () => {
  const r = insertOnSegment(square(), { pi: 0, start: 0, end: 1, offs: [] }, 0.25);
  assert.equal(r.node, 1);
  assert.deepEqual([r.paths[0].nodes[1].x, r.paths[0].nodes.length], [25, 5]);
});

test("splitting a curve keeps its middle where it was", () => {
  const paths = [{ closed: false, nodes: [line(0, 0), off(0, 100), off(100, 100), curve(100, 0)] }];
  const r = insertOnSegment(paths, { pi: 0, start: 0, end: 3, offs: [1, 2] }, 0.5);
  assert.deepEqual([r.paths[0].nodes[r.node].x, r.paths[0].nodes[r.node].y], [50, 75]);
  assert.equal(r.paths[0].nodes.length, 7);
  assert.equal(featureT(paths, { pi: 0, start: 0, end: 3, offs: [1, 2] }, 0.4), 0.5);
});

test("a closed path opens at a node and closes again when its ends meet", () => {
  const open = openAt(square(), 0, 2);
  assert.equal(open[0].closed, false);
  assert.equal(open[0].nodes.length, 5);
  const end = open[0].nodes.length - 1;
  assert.deepEqual(endNear(open, 0, end, 1), { pi: 0, ni: 0 });
  const closed = joinEnds(open, { pi: 0, ni: end }, { pi: 0, ni: 0 });
  assert.equal(closed[0].closed, true);
  assert.equal(closed[0].nodes.length, 4);
});

test("two open paths become one", () => {
  const paths = [{ closed: false, nodes: [line(0, 0), line(50, 0)] }, { closed: false, nodes: [line(100, 0), line(50, 0)] }];
  const joined = joinEnds(paths, { pi: 0, ni: 1 }, { pi: 1, ni: 1 });
  assert.equal(joined.length, 1);
  assert.deepEqual(joined[0].nodes.map((n) => n.x), [0, 50, 100]);
});

test("handles stretch in proportion and mirror across a smooth point", () => {
  const paths = [{ closed: false, nodes: [line(0, 0), off(30, 0), off(70, 0), curve(100, 0)] }];
  const moved = nudgeProportional(paths, new Set(["0:3"]), 10, 0);
  assert.deepEqual(moved[0].nodes.map((n) => n.x), [0, 33, 77, 110]);
  const smooth = [{ closed: false, nodes: [off(40, 10), curve(50, 0, true), off(70, -5)] }];
  const mirrored = mirrorHandle(smooth, 0, 2);
  assert.deepEqual([mirrored[0].nodes[0].x, mirrored[0].nodes[0].y], [30, 5]);
});

test("a component's numbers round-trip through its matrix", () => {
  const parts = { sx: 120, sy: 80, rotation: 30, slant: 10 };
  const m = componentMatrix(parts, [5, 7]);
  assert.deepEqual(componentParts(m), parts);
  assert.deepEqual([m[4], m[5]], [5, 7]);
});
