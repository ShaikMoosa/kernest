// The order the Glyphs views show: letters and numbers first.
import assert from "node:assert/strict";
import { lettersFirst, sameOrderGroup } from "../src/lib/glyphOrder.ts";

const HEX = { A: "0041", B: "0042", a: "0061", b: "0062", one: "0031", space: "0020", "alef-ar": "0627", Agrave: "00C0" };
const glyph = (name) => ({ name, unicode: HEX[name] ?? null });
const order = (...names) => lettersFirst(names.map(glyph)).map((g) => g.name);

assert.deepEqual(order("space", "A", "one", "a", "alef-ar", "B", "b"), ["A", "B", "a", "b", "one", "space", "alef-ar"]);
// Inside a group the font's own order stays, so dragging to reorder still shows.
assert.deepEqual(order("B", "b", "A", "a"), ["B", "A", "b", "a"]);
// Accented letters and alternates are "the rest"; a font with no Latin is unchanged.
assert.deepEqual(order("Agrave", "A.sc", "A"), ["A", "Agrave", "A.sc"]);
assert.deepEqual(order("space", "alef-ar"), ["space", "alef-ar"]);
// A glyph with no Unicode value counts by its one-letter name.
assert.deepEqual(lettersFirst([{ name: "space" }, { name: "Z" }]).map((g) => g.name), ["Z", "space"]);

// A drag between groups would not be seen to move, so it isn't offered.
assert.equal(sameOrderGroup(glyph("A"), glyph("B")), true);
assert.equal(sameOrderGroup(glyph("A"), glyph("a")), false);
assert.equal(sameOrderGroup(glyph("space"), glyph("alef-ar")), true);
console.log("glyphOrder: ok");
