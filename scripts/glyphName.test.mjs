import test from "node:test";
import assert from "node:assert/strict";
import { glyphNameProblem } from "../src/lib/glyphName.ts";

const why = (n, taken) => {
  const p = glyphNameProblem(n, taken);
  return p ? p.template.replace(/\{(\w+)\}/g, (_, k) => p.params[k]) : null;
};

test("good names pass", () => {
  for (const n of ["a", "A.sc", "_part.stem", "f_i", "uni0416", "a-b", ".notdef", ".null", "a".repeat(63)]) {
    assert.equal(glyphNameProblem(n), null, n);
  }
});

test("each refusal says why, in the engine's words", () => {
  assert.equal(why(""), "A glyph name can't be empty.");
  assert.equal(why("1a"), "\"1a\" starts with a digit; glyph names start with a letter or _.");
  assert.equal(why(".alt"), "\".alt\" starts with \".\"; glyph names start with a letter or _.");
  assert.equal(why("-a"), "\"-a\" starts with \"-\"; glyph names start with a letter or _.");
  assert.equal(why("a b"), "\"a b\" contains a space; use only A–Z, a–z, 0–9, period, underscore and hyphen.");
  assert.equal(why("a/b"), "\"a/b\" contains \"/\"; use only A–Z, a–z, 0–9, period, underscore and hyphen.");
  assert.equal(why("é"), "\"é\" contains \"é\"; use only A–Z, a–z, 0–9, period, underscore and hyphen.");
  assert.equal(why("a".repeat(64)), `"${"a".repeat(64)}" is longer than 63 characters.`);
  // Bytes, not characters, as in Rust: 32 two-byte letters are 64 bytes.
  assert.match(why("é".repeat(32)), /longer than 63/);
});

test("a name another glyph has is refused", () => {
  const taken = (n) => n === "a" || n === ".notdef";
  assert.equal(why("a", taken), "Two glyphs can't both be called \"a\".");
  assert.equal(why(".notdef", taken), "Two glyphs can't both be called \".notdef\".");
  assert.equal(glyphNameProblem("b", taken), null);
});
