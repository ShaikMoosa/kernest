import assert from "node:assert/strict";
import { test } from "node:test";
import { rowWindow } from "../src/lib/rowWindow.ts";

test("draws the rows on screen and a few each side", () => {
  assert.deepEqual(rowWindow(5000, 30, 0, 300), { first: 0, last: 26 });
  assert.deepEqual(rowWindow(5000, 30, 3000, 300), { first: 92, last: 118 });
});

test("stops at the end of the list", () => {
  assert.deepEqual(rowWindow(100, 30, 2700, 300), { first: 74, last: 100 });
});

test("a short list is drawn whole, even with an old scroll position", () => {
  assert.deepEqual(rowWindow(3, 30, 9000, 300), { first: 0, last: 3 });
  assert.deepEqual(rowWindow(0, 30, 9000, 300), { first: 0, last: 0 });
});
