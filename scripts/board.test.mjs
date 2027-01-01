// The Board's groups: by shape for the Latin letters, as drawn.
import assert from "node:assert/strict";
import { canDrop, shapeGroups, stemDots } from "../src/lib/board.ts";

const CATEGORY = { E: "Uppercase", B: "Uppercase", O: "Uppercase", H: "Uppercase", Beta: "Uppercase", n: "Lowercase", z: "Lowercase", a: "Lowercase", l: "Lowercase", one: "Number", "alef-ar": "Letter", space: "Separator" };
const glyphs = (...names) => names.map((name) => ({ name, category: CATEGORY[name] }));
const grouped = (...names) => shapeGroups(glyphs(...names)).map(([group, list]) => [group, list.map((g) => g.name).join(" ")]);

assert.deepEqual(grouped("B", "E", "H", "O", "z", "a", "n", "l", "space", "one", "alef-ar", "Beta"), [
  ["Straight capitals", "E H"],
  ["Round and diagonal", "O"],
  ["More capitals", "B Beta"],
  ["Lowercase", "n"],
  ["More lowercase", "l a z"],
  ["Letter", "alef-ar"],
  ["Number", "one"],
  ["Separator", "space"],
]);
// A font with no Latin letters keeps its own groups, and empty ones are left out.
assert.deepEqual(grouped("alef-ar"), [["Letter", "alef-ar"]]);

// A drag is offered only where the card would be seen to move.
const groups = shapeGroups(glyphs("E", "H", "B", "Beta", "one", "space"));
assert.equal(canDrop(groups, "Beta", "B"), true);
assert.equal(canDrop(groups, "B", "Beta"), false); // already just before it
assert.equal(canDrop(groups, "H", "E"), false); // a drawn order
assert.equal(canDrop(groups, "E", "B"), false); // another group
assert.equal(canDrop(groups, "one", "space"), false);
// Dots mark the ends of upright straight edges only.
assert.deepEqual(stemDots("M0 0L90 0L90 700L0 700Z").map(String).sort(), ["0,0", "0,700", "90,0", "90,700"]);
assert.deepEqual(stemDots("M100 0C100 300 400 300 400 0Q250 -200 100 0Z"), []);
console.log("board: ok");
