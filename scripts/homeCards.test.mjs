import { test } from "node:test";
import assert from "node:assert/strict";
import { homeCard } from "../src/lib/homeCards.ts";

const glyph = (name, character, svg, more = {}) => ({ name, character, svg, width: 500, category: "Letter", export: true, ...more });
const metrics = { ascender: 800, descender: -200 };

test("a card counts what is drawn, leaving spaces and unexported glyphs out", () => {
  const card = homeCard({ metrics, glyphs: [
    glyph("n", "n", "M0 0"), glyph("A", "A", ""), glyph("V", "V", ""),
    glyph("space", " ", "", { category: "Separator" }), glyph("_part", null, "M0 0", { export: false }),
  ] }, "n");
  assert.deepEqual([card.drawn, card.total, card.empty, card.glyph], [1, 3, ["A", "V"], "n"]);
});

test("its letters are a word the font can spell, else its first drawn letters", () => {
  const spelled = homeCard({ metrics, glyphs: [..."onx"].map((c) => glyph(c, c, `M${c}`)) });
  assert.deepEqual(spelled.letters, [{ x: 0, d: "Mn" }, { x: 500, d: "Mo" }, { x: 1000, d: "Mn" }, { x: 1500, d: "Mo" }]);
  assert.equal(spelled.width, 2000);
  const other = homeCard({ metrics, glyphs: [glyph("x", "x", "Mx")] });
  assert.deepEqual(other.letters, [{ x: 0, d: "Mx" }]);
});

test("letters too big to keep are left out", () => {
  const card = homeCard({ metrics, glyphs: [glyph("x", "x", "M".repeat(20000))] });
  assert.deepEqual(card.letters, []);
});
