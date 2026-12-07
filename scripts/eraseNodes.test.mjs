import test from "node:test";
import assert from "node:assert/strict";
import { deleteKeepingShape, deleteSegments, fitCubic, wholePaths, withCopies } from "../src/lib/eraseNodes.ts";

const on = (x, y, kind = "line", smooth = false) => ({ x, y, kind, smooth });
const off = (x, y) => ({ x, y, kind: "offcurve", smooth: false });
const square = () => ({ closed: true, nodes: [on(0, 0), on(100, 0), on(100, 100), on(0, 100)] });
const keys = (...k) => new Set(k);

// A half circle of radius 100 from (-100,0) over (0,100) to (100,0), as two
// quarter arcs (kappa 0.5523).
const K = 55.23;
const arc = () => ({
  closed: false,
  nodes: [
    on(-100, 0),
    off(-100, K), off(-K, 100), on(0, 100, "curve", true),
    off(K, 100), off(100, K), on(100, 0, "curve"),
  ],
});

const bez = (a, c1, c2, b, t) => {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  };
};

test("Alt-drag duplicates only whole paths or components", () => {
  const paths = [square(), square()];
  assert.deepEqual(wholePaths(paths, keys("1:0", "1:1", "1:2", "1:3"), 0), [1]);
  assert.equal(wholePaths(paths, keys("1:0", "1:1"), 0), null, "part of a path: points move bare (SMO-91)");
  assert.deepEqual(wholePaths(paths, keys(), 2), [], "components only");
  assert.equal(wholePaths(paths, keys(), 0), null, "nothing selected");
});

test("the copy stays behind and the moved original keeps its index", () => {
  const base = [square(), square()];
  const moved = base.map((p, i) => (i === 1 ? { ...p, nodes: p.nodes.map((n) => ({ ...n, x: n.x + 300 })) } : p));
  const out = withCopies(moved, base, [1], (p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n })) }));
  assert.equal(out.length, 3, "one more path");
  assert.equal(out[1].nodes[0].x, 300, "the selected path moved");
  assert.equal(out[2].nodes[0].x, 0, "its copy is where it was");
});

test("deleting the middle node of an arc keeps the shape within 2 units", () => {
  const out = deleteKeepingShape([arc()], keys("0:3"));
  assert.equal(out.length, 1);
  const n = out[0].nodes;
  assert.deepEqual(n.map((x) => x.kind), ["line", "offcurve", "offcurve", "curve"]);
  // Compare the new curve with the original circle.
  let worst = 0;
  for (let i = 0; i <= 50; i++) {
    const p = bez(n[0], n[1], n[2], n[3], i / 50);
    worst = Math.max(worst, Math.abs(Math.hypot(p.x, p.y) - 100));
  }
  // One cubic can't be a half circle exactly (the best is about 1.8% off); it must stay close.
  assert.ok(worst < 2, `deviation ${worst}`);
  // Tangents keep their direction: straight up at the start, straight down at the end.
  assert.equal(n[1].x, -100);
  assert.equal(n[2].x, 100);
});

test("deleting a node between two pieces of one curve gives back that curve", () => {
  // A cubic split at t=0.5 into two halves: removing the split point refits it.
  const a = { x: 0, y: 0 }, c1 = { x: 0, y: 100 }, c2 = { x: 200, y: 100 }, b = { x: 200, y: 0 };
  const mid = bez(a, c1, c2, b, 0.5);
  const path = {
    closed: false,
    nodes: [on(0, 0), off(0, 50), off(50, 75), on(mid.x, mid.y, "curve", true), off(150, 75), off(200, 50), on(200, 0, "curve")],
  };
  const out = deleteKeepingShape([path], keys("0:3"));
  const n = out[0].nodes;
  let worst = 0;
  for (let i = 0; i <= 50; i++) {
    const p = bez(n[0], n[1], n[2], n[3], i / 50);
    const q = bez(a, c1, c2, b, i / 50);
    worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
  }
  assert.ok(worst < 2, `deviation ${worst}`);
});

test("deleting corners of a straight outline keeps straight lines", () => {
  const out = deleteKeepingShape([square()], keys("0:1"));
  assert.deepEqual(out[0].nodes.map((n) => [n.x, n.y, n.kind]), [[0, 0, "line"], [100, 100, "line"], [0, 100, "line"]]);
  assert.equal(out[0].closed, true);
});

test("deleting the ends of an open path just shortens it, and too few nodes removes it", () => {
  const out = deleteKeepingShape([arc()], keys("0:0"));
  assert.deepEqual(out[0].nodes.map((n) => n.kind), ["line", "offcurve", "offcurve", "curve"]);
  assert.equal(out[0].nodes[0].x, 0);
  assert.deepEqual(deleteKeepingShape([square()], keys("0:0", "0:1", "0:2")), []);
});

test("only handles selected, or quadratic curves: the caller uses the plain delete", () => {
  assert.equal(deleteKeepingShape([arc()], keys("0:1")), null);
  const quad = { closed: false, nodes: [on(0, 0), off(50, 100), on(100, 0, "qcurve")] };
  assert.equal(deleteKeepingShape([quad], keys("0:2")), null);
});

test("Alt+Delete on a selected segment opens a closed path there", () => {
  const out = deleteSegments([square()], keys("0:1", "0:2"));
  assert.equal(out.length, 1);
  assert.equal(out[0].closed, false);
  // Starts after the cut (100,100) and runs round to (100,0).
  assert.deepEqual(out[0].nodes.map((n) => [n.x, n.y]), [[100, 100], [0, 100], [0, 0], [100, 0]]);
});

test("Alt+Delete splits an open path in two, keeping curves", () => {
  const out = deleteSegments([arc()], keys("0:0", "0:3"));
  assert.equal(out.length, 1, "the cut piece at the start leaves one path");
  assert.deepEqual(out[0].nodes.map((n) => n.kind), ["line", "offcurve", "offcurve", "curve"]);
  const line = { closed: false, nodes: [on(0, 0), on(100, 0), on(200, 0), on(300, 0)] };
  const two = deleteSegments([line], keys("0:1", "0:2"));
  assert.deepEqual(two.map((p) => p.nodes.map((n) => n.x)), [[0, 100], [200, 300]]);
  assert.equal(deleteSegments([square()], keys("0:0")), null, "no whole segment selected");
});

test("fitCubic falls back to thirds for a degenerate run", () => {
  const s = { a: { x: 0, y: 0 }, c1: { x: 0, y: 0 }, c2: { x: 90, y: 0 }, b: { x: 90, y: 0 }, line: false, quad: false };
  const { c1, c2 } = fitCubic([s]);
  assert.ok(Number.isFinite(c1.x + c1.y + c2.x + c2.y));
});
