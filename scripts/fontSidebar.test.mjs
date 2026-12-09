import test from "node:test";
import assert from "node:assert/strict";
import { categoryTree, groupFilters } from "../src/lib/fontSidebar.ts";

const glyph = (category, subcategory = "") => ({ category, subcategory });
const ORDER = ["Uppercase", "Lowercase", "Letter", "Number", "Punctuation", "Symbol", "Separator", "Mark", "Other"];

test("the tree counts glyphs per category and lists their subcategories", () => {
  const tree = categoryTree(
    [glyph("Letter", "Ligature"), glyph("Letter", "Ligature"), glyph("Letter", "Combining"), glyph("Letter"), glyph("Number", "Decimal")],
    ORDER,
  );
  assert.deepEqual(tree, [
    { category: "Letter", count: 4, subcategories: [{ name: "Combining", count: 1 }, { name: "Ligature", count: 2 }] },
    { category: "Number", count: 1, subcategories: [{ name: "Decimal", count: 1 }] },
  ]);
});

test("categories keep the sidebar's order, and custom ones follow alphabetically", () => {
  const tree = categoryTree([glyph("Ornament"), glyph("Mark"), glyph("Uppercase"), glyph("Arrows"), glyph("Ornament")], ORDER);
  assert.deepEqual(tree.map((n) => n.category), ["Uppercase", "Mark", "Arrows", "Ornament"]);
  assert.equal(tree.find((n) => n.category === "Ornament").count, 2);
});

test("a category with no subcategories has an empty list", () => {
  const tree = categoryTree([glyph("Uppercase"), glyph("Uppercase")], ORDER);
  assert.deepEqual(tree, [{ category: "Uppercase", count: 2, subcategories: [] }]);
});

test("filters group into folders, ungrouped ones first, in font order", () => {
  const filters = [
    { name: "Loose", kind: "smart" },
    { name: "B", kind: "smart", folder: "Work" },
    { name: "A", kind: "list", folder: "Work" },
    { name: "C", kind: "smart", folder: "Archive" },
  ];
  const grouped = groupFilters(filters);
  assert.deepEqual(grouped.loose.map((f) => f.name), ["Loose"]);
  assert.deepEqual(grouped.folders.map((f) => f.name), ["Archive", "Work"]);
  assert.deepEqual(grouped.folders[1].filters.map((f) => f.name), ["B", "A"]);
});

test("a blank folder counts as no folder", () => {
  const grouped = groupFilters([{ name: "A", kind: "smart", folder: "   " }, { name: "B", kind: "smart" }]);
  assert.deepEqual(grouped.loose.map((f) => f.name), ["A", "B"]);
  assert.deepEqual(grouped.folders, []);
});
