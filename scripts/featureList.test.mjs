import test from "node:test";
import assert from "node:assert/strict";
import { insertSnippet, moveItem } from "../src/lib/featureList.ts";

test("dragging liga above calt reorders the list", () => {
  assert.deepEqual(moveItem(["calt", "liga", "ss01"], 1, 0), ["liga", "calt", "ss01"]);
  assert.deepEqual(moveItem(["calt", "liga", "ss01"], 0, 2), ["liga", "ss01", "calt"]);
});

test("moves past either end are clamped, bad indexes change nothing", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 0, -5), ["a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 99), ["b", "c", "a"]);
  assert.deepEqual(moveItem(["a", "b"], 7, 0), ["a", "b"]);
});

test("a snippet goes in at the cursor and the caret lands after it", () => {
  const r = insertSnippet("", 0, 0, "@C = [a b];\n");
  assert.deepEqual(r, { text: "@C = [a b];\n", caret: 12 });
  const r2 = insertSnippet("one\ntwo\n", 4, 4, "X;\n");
  assert.deepEqual(r2, { text: "one\nX;\ntwo\n", caret: 7 });
});

test("a snippet starts on its own line and replaces the selection", () => {
  const r = insertSnippet("sub a by b;", 11, 11, "X;\n");
  assert.equal(r.text, "sub a by b;\nX;\n");
  assert.equal(r.caret, r.text.length);
  const r2 = insertSnippet("keep\nDROP\nkeep", 5, 9, "NEW");
  assert.equal(r2.text, "keep\nNEW\nkeep");
});
