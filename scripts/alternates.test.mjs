// Keep Alternates Next to Base Glyph ordering (SMO-491).
import assert from "node:assert/strict";
import { alternatesNextToBase } from "../src/lib/alternates.ts";

const order = (...names) => alternatesNextToBase(names.map((name) => ({ name }))).map((g) => g.name);

// Ordinary names never move each other, even when one is a prefix of another.
assert.deepEqual(order("A", "B", "AE"), ["A", "B", "AE"]);
assert.deepEqual(order("A", "B", "A.sc", "a.alt", "AE"), ["A", "A.sc", "B", "a.alt", "AE"]);
// An alternate listed before its base still follows it.
assert.deepEqual(order("e.alt", "d", "e"), ["d", "e", "e.alt"]);
assert.deepEqual(order(".notdef", "n", ".null"), [".notdef", "n", ".null"]);
console.log("alternates: ok");
