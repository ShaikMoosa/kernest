import assert from "node:assert/strict";
import { glyphText, glyphUnder, groupMates, placeAround } from "../src/lib/lineEdit.ts";

const g = (name, width) => ({ type: "glyph", name, svg: name, width, lsb: 1, rsb: 2 });
const rows = [{ cells: [{ ox: 10, oy: 100 }, { ox: 70, oy: 100 }, { ox: 120, oy: 90 }] }];
const lines = [[g("A", 600), g("V", 500), { type: "missing" }]];

const placed = placeAround(rows, lines, { line: 0, index: 1 }, 0.1);
assert.equal(placed.name, "V");
assert.deepEqual(placed.around.map((a) => [a.name, a.x, a.y]), [["A", -600, 0]]);
assert.equal(placeAround(rows, lines, { line: 0, index: 2 }, 0.1), null);
assert.equal(placeAround(rows, lines, { line: 1, index: 0 }, 0.1), null);
assert.equal(glyphText("A.sc"), "/A.sc ");

const glyphs = [
  { name: "O", leftGroup: "O", rightGroup: "O" },
  { name: "D", leftGroup: "H", rightGroup: "O" },
  { name: "Q", leftGroup: "O", rightGroup: "O" },
  { name: "H", leftGroup: null, rightGroup: null },
];
assert.deepEqual(groupMates(glyphs, "O", "left"), ["D", "Q"]);
assert.deepEqual(groupMates(glyphs, "O", "right"), ["Q"]);
assert.deepEqual(groupMates(glyphs, "H", "left"), []);
const metrics = { ascender: 800, descender: -200 };
const beside = { name: "A", x: -600, y: 0, width: 600 };
const below = { name: "B", x: -50, y: -1000, width: 600 };
assert.equal(glyphUnder([beside, below], { x: -10, y: 100 }, 500, metrics), beside);
assert.equal(glyphUnder([beside, below], { x: 100, y: -600 }, 500, metrics), below);
assert.equal(glyphUnder([beside, below], { x: 100, y: 100 }, 500, metrics), undefined);
console.log("line-edit: ok");
