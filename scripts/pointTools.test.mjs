import assert from "node:assert/strict";
import { test } from "node:test";
import { compareThickness, straighten, thicknessAt, thicknesses, wholeShapes } from "../src/lib/pointTools.ts";
import { matchingPreset } from "../src/lib/viewPresets.ts";

const n = (x, y, kind = "line", smooth = false) => ({ x, y, kind, smooth });
const rect = (x, y, w, h) => ({ closed: true, nodes: [n(x, y), n(x + w, y), n(x + w, y + h), n(x, y + h)] });

test("thickness is measured across the ink, through overlapping shapes", () => {
  const stem = rect(0, 0, 90, 500);
  const bar = rect(0, 420, 300, 80);
  assert.deepEqual(thicknessAt([stem], 0, 1), { axis: "stem", width: 90 });
  assert.deepEqual(thicknessAt([stem], 0, 2), { axis: "bar", width: 500 });
  assert.deepEqual(thicknessAt([stem, bar], 1, 2), { axis: "bar", width: 80 });
  assert.equal(thicknesses([stem]).length, 4);
});

test("compares with other letters", () => {
  const mine = { axis: "stem", width: 90 };
  assert.deepEqual(compareThickness(mine, [{ name: "h", all: [{ axis: "stem", width: 91 }] }, { name: "o", all: [{ axis: "stem", width: 96 }] }]), { same: ["h"] });
  assert.deepEqual(compareThickness(mine, [{ name: "o", all: [{ axis: "stem", width: 94 }] }]), { name: "o", diff: -4 });
  assert.equal(compareThickness(mine, [{ name: "o", all: [{ axis: "bar", width: 90 }] }]), null);
});

test("straighten drops the handles of the segments at the point", () => {
  const path = { closed: false, nodes: [n(0, 0), n(0, 50, "offcurve"), n(50, 100, "offcurve"), n(100, 100, "curve", true)] };
  const [out] = straighten([path], new Set(["0:3"]));
  assert.deepEqual(out.nodes.map((q) => [q.x, q.y, q.kind, q.smooth]), [[0, 0, "line", false], [100, 100, "line", false]]);
  assert.equal(straighten([out], new Set(["0:1"])), null);
});

test("whole shapes and view presets", () => {
  assert.equal(wholeShapes([rect(0, 0, 1, 1)], new Set(["0:0", "0:1", "0:2", "0:3"])), true);
  assert.equal(wholeShapes([rect(0, 0, 1, 1)], new Set(["0:0"])), false);
  assert.equal(matchingPreset([{ id: "nodes", on: true }, { id: "hints", on: false }]), "drawing");
  assert.equal(matchingPreset([{ id: "nodes", on: false }, { id: "hints", on: true }]), null);
});
