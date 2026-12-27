import assert from "node:assert/strict";
import { test } from "node:test";
import { stripText, styleName } from "../src/lib/betweenMasters.ts";

const letters = new Set([..."humor", "n", "space"]);

test("sets the edited glyph before the word, or the word alone when it is in it", () => {
  assert.equal(stripText("n", letters), "/n/space/h/u/m/o/u/r");
  assert.equal(stripText("o", letters), "/h/u/m/o/u/r");
});

test("sets the glyph alone when the font lacks a letter of the word", () => {
  assert.equal(stripText("n", new Set(["n", "h"])), "/n");
});

test("names a round weight as usual, and numbers the rest", () => {
  const n = (i) => `Instance ${i}`;
  assert.equal(styleName({ wght: 500 }, [], n), "Medium");
  assert.equal(styleName({ wght: 500 }, ["Medium"], n), "Instance 2");
  assert.equal(styleName({ wght: 550 }, ["Instance 2"], n), "Instance 3");
  assert.equal(styleName({ wght: 500, wdth: 100 }, [], n), "Instance 1");
});
