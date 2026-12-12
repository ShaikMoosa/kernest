import { test } from "node:test";
import assert from "node:assert/strict";
import { hasHint, hintsFor, makeHint, pickNode } from "../src/lib/ttHints.ts";

test("each hint kind takes its nodes in pick order", () => {
  assert.deepEqual(makeHint("anchor", [[0, 1]], true), { kind: "anchor", horizontal: true, origin: [0, 1] });
  assert.deepEqual(makeHint("stem", [[0, 1], [0, 4]], false), { kind: "stem", horizontal: false, origin: [0, 1], target: [0, 4] });
  assert.deepEqual(makeHint("interpolate", [[1, 2], [0, 0], [0, 5]], true), { kind: "interpolate", horizontal: true, origin: [1, 2], other1: [0, 0], other2: [0, 5] });
  assert.deepEqual(makeHint("diagonal", [[0, 0], [0, 1], [0, 2], [0, 3]], false), { kind: "diagonal", horizontal: false, origin: [0, 0], target: [0, 1], other1: [0, 2], other2: [0, 3] });
  // The wrong number of nodes makes no hint.
  assert.equal(makeHint("stem", [[0, 1]], true), null);
  assert.equal(makeHint("anchor", [[0, 1], [0, 2]], true), null);
});

test("Shift adds and removes nodes; a plain click starts over", () => {
  let p = pickNode([], [0, 1], false);
  p = pickNode(p, [0, 2], true);
  assert.deepEqual(p, [[0, 1], [0, 2]]);
  assert.deepEqual(pickNode(p, [0, 1], true), [[0, 2]]);
  assert.deepEqual(pickNode(p, [3, 3], false), [[3, 3]]);
  // At most four are kept, the newest last.
  let many = [];
  for (let i = 0; i < 6; i++) many = pickNode(many, [0, i], true);
  assert.deepEqual(many, [[0, 2], [0, 3], [0, 4], [0, 5]]);
});

test("hints are shown per direction, and duplicates are found", () => {
  const list = [makeHint("anchor", [[0, 1]], true), makeHint("anchor", [[0, 2]], false), makeHint("stem", [[0, 1], [0, 2]], true)];
  assert.deepEqual(hintsFor(list, true).map((x) => x.index), [0, 2]);
  assert.deepEqual(hintsFor(list, false).map((x) => x.index), [1]);
  assert.equal(hasHint(list, makeHint("anchor", [[0, 1]], true)), true);
  assert.equal(hasHint(list, makeHint("anchor", [[0, 1]], false)), false);
});

test("a selected hint is found again after the list changes", async () => {
  const { indexOfHint } = await import("../src/lib/ttHints.ts");
  const a = makeHint("anchor", [[0, 1]], true);
  const s = makeHint("stem", [[0, 1], [0, 2]], true);
  assert.equal(indexOfHint([a, s], s), 1);
  // Undo took the first one away: the stem is now first, not gone.
  assert.equal(indexOfHint([s], s), 0);
  // Its rounding changed: still the same hint.
  assert.equal(indexOfHint([{ ...s, rounding: "roundUp" }], s), 0);
  assert.equal(indexOfHint([a], s), -1);
});
