import test from "node:test";
import assert from "node:assert/strict";
import { matching } from "../src/lib/menuFilter.ts";

const entries = [
  { path: "File", label: "Save" },
  { path: "Window", label: "Spacing", oldNames: ["Kerning"] },
];
const found = (query) => matching(entries, query).map((e) => e.label);

test("every word must be in the menu path or the name", () => {
  assert.deepEqual(found("file sav"), ["Save"]);
  assert.deepEqual(found("window save"), []);
  assert.deepEqual(found("  "), ["Save", "Spacing"]);
});

test("a renamed command is still found by its old name", () => {
  assert.deepEqual(found("kern"), ["Spacing"]);
});
