import test from "node:test";
import assert from "node:assert/strict";
import { notDrawn, sameWidth, usesPart } from "../src/lib/similar.ts";
import { boardGroups, boardRows, canDrop, visibleRows } from "../src/lib/board.ts";

const g = (name, width = 500, extra = {}) => ({ name, width, svg: "M0 0", category: "Uppercase", ...extra });

test("Same width matches any selected width, to the whole unit", () => {
  const glyphs = [g("H", 600), g("N", 600.2), g("I", 300), g("J", 300), g("O", 640)];
  assert.deepEqual(sameWidth(glyphs, new Set(["H", "I"])), ["H", "N", "I", "J"]);
  assert.deepEqual(sameWidth(glyphs, new Set()), []);
});

test("Uses this part follows parts of parts, in the font's order", () => {
  const glyphs = [g("Aringacute", 500, { components: ["Aring", "acutecomb"] }), g("A"), g("Aring", 500, { components: ["A"] }), g("B")];
  assert.deepEqual(usesPart(glyphs, new Set(["A"])), ["Aringacute", "Aring"]);
  assert.deepEqual(usesPart(glyphs, new Set(["B"])), []);
});

test("Parts that use each other don't loop", () => {
  const glyphs = [g("a", 500, { components: ["b"] }), g("b", 500, { components: ["a"] })];
  assert.deepEqual(usesPart(glyphs, new Set(["a"])), ["a", "b"]);
});

test("Not drawn yet is every glyph without outlines", () => {
  assert.deepEqual(notDrawn([g("a"), g("b", 500, { svg: "" })]), ["b"]);
});

test("The board lists known groups first and cuts them into rows", () => {
  const glyphs = [g("one", 500, { category: "Number" }), g("A"), g("x", 500, { category: "Odd" }), g("B"), g("C")];
  const groups = boardGroups(glyphs, ["Uppercase", "Number"]);
  assert.deepEqual(groups.map(([name]) => name), ["Uppercase", "Number", "Odd"]);
  const rows = boardRows(groups, 2);
  assert.deepEqual(rows.map((r) => [r.kind, r.glyphs.map((x) => x.name).join(" ")]), [
    ["heading", "A B C"], ["cards", "A B"], ["cards", "C"], ["heading", "one"], ["cards", "one"], ["heading", "x"], ["cards", "x"],
  ]);
});

test("Only rows near the view are drawn, and the spacers keep the height", () => {
  const heights = Array.from({ length: 100 }, () => 100);
  const at = visibleRows(heights, 5000, 500, 200);
  assert.deepEqual([at.first, at.last], [48, 57]);
  assert.equal(at.above + (at.last - at.first) * 100 + at.below, 10000);
  // A scroll position left over from a longer list still shows rows.
  const short = visibleRows([100, 100], 9000, 500, 0);
  assert.deepEqual([short.first, short.last], [0, 2]);
  assert.deepEqual(visibleRows([], 0, 500), { first: 0, last: 0, above: 0, below: 0 });
});

test("A card can be dropped only where the board would show it move", () => {
  const laidOut = [g("A"), g("B"), g("C"), g("one", 500, { category: "Number" })];
  assert.equal(canDrop(laidOut, "C", "A"), true);
  assert.equal(canDrop(laidOut, "A", "C"), true);
  assert.equal(canDrop(laidOut, "B", "A"), true);
  // Already just before it: only the font's order would change.
  assert.equal(canDrop(laidOut, "A", "B"), false);
  assert.equal(canDrop(laidOut, "one", "A"), false);
  assert.equal(canDrop(laidOut, "gone", "A"), false);
});
