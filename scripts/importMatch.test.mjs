import { test } from "node:test";
import assert from "node:assert/strict";
import { addable, fitFor, kindOf, letterBox, matchGlyph } from "../src/lib/importMatch.ts";

const metrics = { ascender: 800, capHeight: 700, xHeight: 500, descender: -200, italicAngle: 0 };
const glyphs = [{ name: "a", character: "a" }, { name: "period", character: "." }];

test("a file goes to the glyph of its name or its character, else keeps the name", () => {
  assert.equal(matchGlyph("C:\\x\\a.svg", glyphs), "a");
  assert.equal(matchGlyph("C:\\x\\..svg", glyphs), "period");
  assert.equal(matchGlyph("C:\\x\\omega.svg", glyphs), "omega");
  assert.equal(addable("omega"), true);
  assert.equal(addable("my drawing (2)"), false);
});

test("letters are fitted to their own heights", () => {
  assert.deepEqual(["H", "n", "b", "p", "j"].map((c) => letterBox(c, metrics).fit), [[0, 700], [0, 500], [0, 800], [-200, 500], [-200, 800]]);
  assert.equal(fitFor("keep", "n", metrics, 1000), null);
  assert.deepEqual(fitFor("em", "n", metrics, 1000), [-200, 800]);
});

test("a file's ending says what it is", () => {
  assert.deepEqual(["a.SVG", "a.png", "a.afm", "a.fea", "a.ufo", "a.ttf"].map(kindOf), ["drawings", "pictures", "metrics", "features", "font", "font"]);
});
