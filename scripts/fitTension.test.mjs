import test from "node:test";
import assert from "node:assert/strict";
import { currentTension, selectionSpan, setTension, stemMatches, tensionPresets } from "../src/lib/fitTension.ts";

const on = (x, y, kind = "line", smooth = false) => ({ x, y, kind, smooth });
const off = (x, y) => ({ x, y, kind: "offcurve", smooth: false });
const keys = (...k) => new Set(k);

// A quarter circle of radius 200 from (200,0) to (0,200); its handle lines meet at
// the corner (200,200), 200 units from each end.
const quarter = (k = 110) => ({ closed: false, nodes: [on(200, 0), off(200, k), off(k, 200), on(0, 200, "curve")] });

test("Fit Curve 55% puts the handles at 55% of the corner distance", () => {
  const out = setTension([quarter(150)], keys("0:0", "0:3"), 55);
  assert.ok(out);
  assert.deepEqual([out[0].nodes[1].x, out[0].nodes[1].y], [200, 110]);
  assert.deepEqual([out[0].nodes[2].x, out[0].nodes[2].y], [110, 200]);
  const seventy = setTension([quarter()], keys("0:1"), 70);
  assert.deepEqual([seventy[0].nodes[1].y, seventy[0].nodes[2].x], [140, 140]);
});

test("a selected handle picks its segment; unselected segments stay", () => {
  const p = { closed: false, nodes: [...quarter().nodes, off(-50, 200), off(-100, 150), on(-100, 100, "curve")] };
  const out = setTension([p], keys("0:2"), 80);
  assert.equal(out[0].nodes[2].x, 160); // 80% of the 200 from (0,200) to the corner
  assert.deepEqual(out[0].nodes.slice(4), p.nodes.slice(4));
});

test("a closed path's first segment (handles at the end) is found", () => {
  const p = { closed: true, nodes: [on(0, 200, "curve"), on(200, 0, "line"), off(200, 110), off(110, 200)] };
  const out = setTension([p], keys("0:0", "0:1"), 70);
  assert.deepEqual([out[0].nodes[2].y, out[0].nodes[3].x], [140, 140]);
});

test("parallel or diverging handles are skipped", () => {
  const parallel = { closed: false, nodes: [on(0, 0), off(0, 50), off(100, 50), on(100, 0, "curve")] };
  assert.equal(setTension([parallel], keys("0:0", "0:3"), 70), null);
  const away = { closed: false, nodes: [on(0, 0), off(-20, -50), off(120, -50), on(100, 0, "curve")] };
  assert.equal(setTension([away], keys("0:0", "0:3"), 70), null);
});

test("handles that only meet far away are left alone (half of a two-node circle)", () => {
  // A circle of radius 100 drawn with two nodes: each segment is a half circle whose
  // handles are nearly parallel (4/3 of the radius long, slightly tilted).
  const k = 133;
  const half = { closed: false, nodes: [on(100, 0), off(100, k), off(-97, k), on(-100, 0, "curve")] };
  assert.equal(setTension([half], keys("0:0", "0:3"), 55), null);
  assert.equal(currentTension([half], keys("0:0", "0:3")), null);
  // A 120-degree arc still has a usable corner.
  const r = 100, a0 = 0, a1 = (2 * Math.PI) / 3, h = (4 / 3) * Math.tan((a1 - a0) / 4) * r;
  const arc = { closed: false, nodes: [
    on(r, 0),
    off(r, h),
    off(r * Math.cos(a1) + h * Math.sin(a1), r * Math.sin(a1) - h * Math.cos(a1)),
    on(r * Math.cos(a1), r * Math.sin(a1), "curve"),
  ] };
  assert.ok(setTension([arc], keys("0:0", "0:3"), 70));
});

test("nothing selected, a locked path, or no change gives null", () => {
  assert.equal(setTension([quarter()], keys(), 70), null);
  assert.equal(setTension([{ ...quarter(), locked: true }], keys("0:0", "0:3"), 70), null);
  assert.equal(setTension([quarter()], keys("0:0", "0:3"), 55), null);
});

test("the current tension reads back, and mixed segments say so", () => {
  assert.deepEqual(currentTension([quarter()], keys("0:1")), { percent: 55, mixed: false });
  const two = [quarter(110), { ...quarter(160) }];
  assert.deepEqual(currentTension(two, keys("0:1", "1:1")), { percent: 68, mixed: true });
  assert.equal(currentTension([quarter()], keys()), null);
});

test("presets run evenly from min to max", () => {
  assert.deepEqual(tensionPresets(55, 85), [55, 59, 64, 68, 72, 76, 81, 85]);
  assert.deepEqual(tensionPresets(85, 55, 4), [55, 65, 75, 85]);
});

test("Dimensions marks a stem 88 when two nodes 88 apart are selected", () => {
  const p = { closed: true, nodes: [on(100, 0), on(188, 0), on(188, 700), on(100, 700)] };
  const span = selectionSpan([p], keys("0:0", "0:1"));
  assert.deepEqual(span, { dx: 88, dy: 0 });
  assert.equal(stemMatches({ name: "V", horizontal: false, value: 88 }, span), true);
  assert.equal(stemMatches({ name: "H", horizontal: true, value: 88 }, span), false);
  assert.equal(stemMatches({ name: "V", horizontal: false, value: 90 }, span), false);
  assert.equal(stemMatches({ name: "H", horizontal: true, value: 700 }, selectionSpan([p], keys("0:1", "0:2"))), true);
});

test("Dimensions needs exactly two on-curve nodes", () => {
  const p = quarter();
  assert.equal(selectionSpan([p], keys("0:0")), null);
  assert.equal(selectionSpan([p], keys("0:0", "0:1")), null); // one is a handle
  assert.deepEqual(selectionSpan([p], keys("0:0", "0:3", "9:9")), { dx: 200, dy: 200 }, "keys of missing nodes are ignored");
  assert.deepEqual(selectionSpan([p], keys("0:0", "0:3")), { dx: 200, dy: 200 });
});
