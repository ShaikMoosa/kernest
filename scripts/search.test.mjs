// Search and do anything (SMO-533).
import test from "node:test";
import assert from "node:assert/strict";
import { handbookPages, matchingGlyphs, search } from "../src/lib/search.ts";

const g = (name, character, unicode) => ({ name, character, unicode });
const glyphs = [g("Aacute", "Á", "00C1"), g("A", "A", "0041"), g("B", "B", "0042"), g("a", "a", "0061"), g("f_i", null, null)];

test("glyphs are found by name, character and code point, the exact one first", () => {
  assert.equal(matchingGlyphs(glyphs, "A")[0].name, "A");
  assert.deepEqual(matchingGlyphs(glyphs, "u+0042").map((x) => x.name), ["B"]);
  assert.deepEqual(matchingGlyphs(glyphs, "Á").map((x) => x.name), ["Aacute"]);
  assert.deepEqual(matchingGlyphs(glyphs, "f_").map((x) => x.name), ["f_i"]);
  assert.deepEqual(matchingGlyphs(glyphs, "  "), []);
});

test("Handbook headings get the anchors GitHub gives them", () => {
  const pages = handbookPages("# Kernest\n## Editing a glyph\n### Strokes and pen points\n```\n# not a heading\n```\n## Export\n### Editing a glyph\n");
  assert.deepEqual(pages.map((p) => [p.path, p.anchor]), [["", "editing-a-glyph"], ["Editing a glyph", "strokes-and-pen-points"], ["", "export"], ["Export", "editing-a-glyph-1"]]);
});

test("with no query only the commands show", () => {
  const all = { commands: [{ path: "File", label: "Save" }], settings: [{ path: "Settings", label: "Appearance" }], glyphs, help: [] };
  assert.deepEqual(search(all, ""), { commands: all.commands, settings: [], glyphs: [], help: [] });
  assert.equal(search(all, "appear").settings.length, 1);
});
