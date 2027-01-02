import assert from "node:assert/strict";
import { test } from "node:test";
import { masterColumns } from "../src/lib/masterColumns.ts";

test("shows every master when there are three or fewer, in their own order", () => {
  assert.deepEqual(masterColumns(["L", "B"], 1), { shown: ["L", "B"], col: 1 });
  assert.deepEqual(masterColumns(["L", "R", "B"], 0), { shown: ["L", "R", "B"], col: 0 });
});

test("keeps the edited master among three of many", () => {
  assert.deepEqual(masterColumns([0, 1, 2, 3, 4], 0), { shown: [0, 1, 2], col: 0 });
  assert.deepEqual(masterColumns([0, 1, 2, 3, 4], 2), { shown: [1, 2, 3], col: 1 });
  assert.deepEqual(masterColumns([0, 1, 2, 3, 4], 4), { shown: [2, 3, 4], col: 2 });
});

test("a hidden master leaves its column, never the edited one", () => {
  const all = ["a", "b", "c", "d"].map((id) => ({ id }));
  const ids = (r) => [r.shown.map((m) => m.id).join(""), r.col];
  assert.deepEqual(ids(masterColumns(all, 0, new Set(["b"]))), ["acd", 0]);
  assert.deepEqual(ids(masterColumns(all, 0, new Set(["a"]))), ["abc", 0]);
  assert.deepEqual(ids(masterColumns(all, 2, new Set(["a", "b", "d"]))), ["c", 0]);
});
