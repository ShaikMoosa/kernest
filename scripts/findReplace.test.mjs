import test from "node:test";
import assert from "node:assert/strict";
import { findAll, findNext, replaceAll, replaceAt } from "../src/lib/findReplace.ts";

const plain = { matchCase: false, regex: false };

test("plain text is found as typed, with or without case", () => {
  assert.deepEqual(findAll("a.A.a", "a.", plain), [[0, 2], [2, 4]]);
  assert.deepEqual(findAll("aA", "a", { ...plain, matchCase: true }), [[0, 1]]);
  assert.deepEqual(findNext("abab", "ab", plain, 1), [2, 4]);
  assert.deepEqual(findNext("abab", "ab", plain, 3), [0, 2]);
  assert.equal(findNext("abab", "x", plain, 0), null);
});

test("patterns use groups; an invalid or empty one finds nothing", () => {
  const regex = { matchCase: false, regex: true };
  assert.equal(replaceAll("a1 b22", "([a-z])(\\d+)", "$2$1", regex), "1a 22b");
  assert.equal(replaceAll("a1", "a", "$&", plain), "$&1");
  assert.deepEqual(findAll("abc", "(", regex), []);
  assert.deepEqual(findAll("abc", "x*", regex), []);
  assert.equal(replaceAll("abc", "", "z", plain), "abc");
});

test("replacing one match keeps the pattern's surroundings", () => {
  const regex = { matchCase: false, regex: true };
  assert.equal(replaceAt("ac ab ab", "a(?=b)", "x", regex, 3), "ac xb ab");
  assert.equal(replaceAt("abab", "ab", "$&", { matchCase: false, regex: false }, 2), "ab$&");
});
