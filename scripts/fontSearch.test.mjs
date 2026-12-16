import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PATTERN_LENGTH, compileSearch, matchesSearch } from "../src/lib/fontSearch.ts";

const glyph = (name, extra = {}) => ({ name, unicode: null, character: null, ...extra });
const names = (list, query, regex) => list.filter((g) => matchesSearch(g, compileSearch(query, regex))).map((g) => g.name);

test("an empty query matches everything", () => {
  assert.equal(compileSearch("", false).kind, "empty");
  assert.equal(compileSearch("   ", true).kind, "empty");
  assert.equal(matchesSearch(glyph("a"), compileSearch("", false)), true);
});

test("plain text matches the name, the Unicode value and the character", () => {
  const list = [glyph("Aacute", { unicode: "00C1", character: "Á" }), glyph("B", { unicode: "0042", character: "B" }), glyph("one")];
  assert.deepEqual(names(list, "acute"), ["Aacute"]);
  assert.deepEqual(names(list, "ACUTE"), ["Aacute"]);
  assert.deepEqual(names(list, "0042"), ["B"]);
  assert.deepEqual(names(list, "u+0042"), ["B"]);
  assert.deepEqual(names(list, "B"), ["B"]);
  // A name that merely looks like a pattern stays plain text.
  assert.deepEqual(names(list, "a.cute"), []);
});

test("regex matches names only, and is case-sensitive", () => {
  const list = [glyph("a.sc"), glyph("a.scx"), glyph("A.SC"), glyph("b.sc"), glyph("a", { unicode: "0061", character: "a" })];
  assert.deepEqual(names(list, ".*\\.sc$", true), ["a.sc", "b.sc"]);
  assert.deepEqual(names(list, "^a\\.", true), ["a.sc", "a.scx"]);
  // Case is matched as written; a class asks for both.
  assert.deepEqual(names(list, "^[aA]\\.", true), ["a.sc", "a.scx", "A.SC"]);
  // The Unicode value and the character are not searched in regex mode.
  assert.deepEqual(names(list, "^0061$", true), []);
});

test("spaces around a regex are trimmed, as in plain text", () => {
  const list = [glyph("a.sc"), glyph("a.scx"), glyph("ab"), glyph("bxsc")];
  assert.deepEqual(names(list, "^a\\. ", true), ["a.sc", "a.scx"]);
  assert.deepEqual(names(list, "  \\.sc$", true), ["a.sc"]);
  // Only the ends are trimmed; the length limit counts the trimmed pattern.
  assert.equal(compileSearch(` ${"a".repeat(MAX_PATTERN_LENGTH)} `, true).kind, "regex");
});

test("an invalid pattern reports an error and matches nothing", () => {
  const s = compileSearch("a(", true);
  assert.equal(s.kind, "error");
  assert.equal(s.code, "invalid");
  assert.equal(matchesSearch(glyph("a("), s), false);
});

test("a pattern that could backtrack forever is refused", () => {
  for (const p of ["(a+)+", "(a*)*", "(a|aa)+", "([a-z]+)+$"]) {
    assert.equal(compileSearch(p, true).code, "unsafe", p);
  }
  // Ordinary patterns are left alone.
  for (const p of ["^a\\.", ".*\\.sc$", "(ab)+", "[a-z]{2,4}", "a{2,}"]) {
    assert.equal(compileSearch(p, true).kind, "regex", p);
  }
});

test("an over-long pattern is refused", () => {
  const long = "a".repeat(MAX_PATTERN_LENGTH + 1);
  assert.equal(compileSearch(long, true).code, "tooLong");
  assert.equal(compileSearch("a".repeat(MAX_PATTERN_LENGTH), true).kind, "regex");
});

test("the regex toggle is remembered as a preference, not read from the query", () => {
  assert.equal(compileSearch(".*\\.sc$", false).kind, "text");
  assert.equal(compileSearch(".*\\.sc$", true).kind, "regex");
});

test("plain search can match case and looks in notes", () => {
  const g = { name: "Aacute", note: "Check the Accent" };
  assert.equal(matchesSearch(g, compileSearch("aac", false)), true);
  assert.equal(matchesSearch(g, compileSearch("aac", false, true)), false);
  assert.equal(matchesSearch(g, compileSearch("accent", false)), true);
  assert.equal(matchesSearch(g, compileSearch("accent", false, true)), false);
});
