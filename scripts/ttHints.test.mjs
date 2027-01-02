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
  // At most sixteen are kept, the newest last.
  let many = [];
  for (let i = 0; i < 18; i++) many = pickNode(many, [0, i], true);
  assert.deepEqual([many.length, many[0], many[15]], [16, [0, 2], [0, 17]]);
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

test("delta sizes are read in both forms and written back", async () => {
  const { deltaShifts, withDeltaShifts, makeDelta } = await import("../src/lib/ttHints.ts");
  const h = { kind: "delta", horizontal: true, origin: [0, 2], extra: 'place = (1, 2);\nsettings = { ppm = { 14 = { x = 1; y = -0.25; }; 13 = "0.5"; 20 = { x = 1; }; }; };\n' };
  assert.deepEqual(deltaShifts(h), [[13, 0.5], [14, -0.25]]);
  assert.deepEqual(deltaShifts({ ...h, horizontal: false }), [[13, 0.5], [14, 1], [20, 1]]);
  // Changing the y shifts keeps the x ones and the other settings.
  const changed = withDeltaShifts(h, [[14, 0.125], [16, 1]]);
  assert.equal(changed.extra, "place = (1, 2);\nsettings = { ppm = { 14 = { x = 1; y = 0.125; }; 16 = { y = 1; }; 20 = { x = 1; }; }; };\n");
  assert.deepEqual(deltaShifts(changed), [[14, 0.125], [16, 1]]);
  assert.deepEqual(deltaShifts({ ...changed, horizontal: false }), [[14, 1], [20, 1]]);
  // A new delta, and one with no sizes left.
  const d = makeDelta([1, 3], false, 12, -0.5);
  assert.deepEqual(d, { kind: "delta", horizontal: false, origin: [1, 3], extra: "settings = { ppm = { 12 = { x = -0.5; }; }; };\n" });
  assert.deepEqual(withDeltaShifts(d, []), { kind: "delta", horizontal: false, origin: [1, 3] });
});

test("picked nodes make several hints at once, as in Glyphs", async () => {
  const { makeHints } = await import("../src/lib/ttHints.ts");
  const n = [[0, 0], [0, 1], [0, 2], [0, 3]];
  assert.equal(makeHints("anchor", n, true).length, 4);
  assert.deepEqual(makeHints("stem", n, true).map((h) => [h.origin, h.target]), [[n[0], n[1]], [n[2], n[3]]]);
  assert.equal(makeHints("stem", n.slice(0, 3), true).length, 0);
  assert.deepEqual(makeHints("align", n.slice(0, 3), true).map((h) => [h.origin, h.target, h.rounding]), [[n[0], n[1], "dontRound"], [n[0], n[2], "dontRound"]]);
  // The one node nothing holds yet is the one that moves.
  const held = makeHints("anchor", [n[0], n[2]], true);
  const [i] = makeHints("interpolate", [n[0], n[1], n[2]], true, held);
  assert.deepEqual([i.origin, i.other1, i.other2], [n[1], n[0], n[2]]);
});

test("three stems make a triple, and come apart together", async () => {
  const { canTriple, clearTriple, makeHints, makeTriple, removeHint, reverseHint } = await import("../src/lib/ttHints.ts");
  const stems = makeHints("stem", [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]], true);
  const list = [stems[0], makeHints("anchor", [[3, 0]], true)[0], stems[1], stems[2]];
  assert.equal(canTriple(list, [0, 2]), false);
  assert.equal(canTriple(list, [0, 1, 2]), false);
  const tripled = makeTriple(list, [0, 2, 3]);
  assert.deepEqual(tripled.map((h) => !!h.triple), [false, true, true, true]);
  assert.deepEqual(clearTriple(tripled, 2), [list[1], stems[0], stems[1], stems[2]]);
  assert.deepEqual(reverseHint(stems[0]), { ...stems[0], origin: [0, 1], target: [0, 0] });
  // Removing one stem of a triple leaves the other two plain.
  assert.deepEqual(removeHint(tripled, 2), [list[1], stems[0], stems[2]]);
});

test("a shift set back to 0 takes its hint away, and a shift of 0 adds none", async () => {
  const { shiftDeltas, makeDelta, makeHints } = await import("../src/lib/ttHints.ts");
  const snap = { kind: "anchor", horizontal: false, origin: [0, 0] };
  const delta = makeDelta([0, 1], false, 16, 0.5);
  assert.deepEqual(shiftDeltas([snap, delta], [1], [], false, 16, 0), [snap]);
  assert.deepEqual(shiftDeltas([snap], [], [[0, 1]], false, 16, 0), [snap]);
  assert.deepEqual(shiftDeltas([snap], [], [[0, 1]], false, 16, 0.5), [snap, delta]);
  // A shift at another size keeps the hint.
  const two = shiftDeltas([delta], [0], [], false, 12, 0.25);
  assert.equal(shiftDeltas(two, [0], [], false, 12, 0).length, 1);
});
