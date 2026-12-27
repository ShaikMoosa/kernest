import test from "node:test";
import assert from "node:assert/strict";
import { moveBefore, planRename } from "../src/lib/organise.ts";

const all = [".notdef", "E", "F", "E.ss01"];
const rule = { mode: "add", find: "", replace: "", regex: false, suffix: "" };

test("adding an ending lists the new names and the ones already taken", () => {
  const plan = planRename(["E", "F"], { ...rule, suffix: ".ss01" }, all);
  assert.deepEqual(plan.renames, { E: "E.ss01", F: "F.ss01" });
  assert.deepEqual([...plan.taken], ["E.ss01"]);
  assert.ok(plan.clash);
  assert.equal(plan.invalid, null);
});

test("removing an ending, find and replace, and a bad pattern", () => {
  assert.deepEqual(planRename(["E", "E.ss01"], { ...rule, mode: "remove", suffix: ".ss01" }, all).renames, { "E.ss01": "E" });
  assert.deepEqual(planRename(["F"], { ...rule, mode: "replace", find: "(F)", replace: "$1.alt", regex: true }, all).renames, { F: "F.alt" });
  const bad = planRename(["F"], { ...rule, mode: "replace", find: "(", regex: true }, all);
  assert.ok(bad.badRegex);
  assert.deepEqual(bad.renames, {});
});

test("moving a glyph before another keeps every name once", () => {
  assert.deepEqual(moveBefore(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(moveBefore(["a", "b", "c"], "a", "a"), ["a", "b", "c"]);
  assert.deepEqual(moveBefore(["a", "b"], "x", "a"), ["a", "b"]);
});
