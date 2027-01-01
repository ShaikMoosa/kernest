import { test } from "node:test";
import assert from "node:assert/strict";
import { sameAs, wordWith } from "../src/lib/drawWords.ts";

const names = new Set([..."nmhoHIOQTEcdu", "eacute", "Eacute"]);

test("Same as names the closest relative", () => {
  assert.equal(sameAs("n", names), "m");
  assert.equal(sameAs("h", names), "n");
  assert.equal(sameAs("d", names), "o");
  assert.equal(sameAs("o", names), "c");
  assert.equal(sameAs("H", names), "I");
  assert.equal(sameAs("T", names), "H");
  assert.equal(sameAs("O", names), "Q");
  assert.equal(sameAs("eacute", names), "o");
  assert.equal(sameAs("Eacute", names), "H");
  assert.equal(sameAs("period", names), null);
  assert.equal(sameAs("n", new Set(["n"])), null);
});

test("In a word uses only letters the font has drawn", () => {
  const drawn = new Set([..."humornoHO"]);
  assert.equal(wordWith("n", drawn), "noon");
  assert.equal(wordWith("m", drawn), "humour");
  assert.equal(wordWith("H", drawn), "HOH");
  // Nothing on the list fits: the letter between two of n, o or H.
  assert.equal(wordWith("x", new Set(["x", "n", "o"])), "nnxoo");
});
