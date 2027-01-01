// The right panel shows four label colours, and always the one in use.
import assert from "node:assert/strict";
import { rowColors } from "../src/lib/colorLabels.ts";

const FOUR = [0, 1, 5, 7]; // Red, Orange, Dark Green, Blue
assert.deepEqual(rowColors([undefined, undefined]), FOUR);
assert.deepEqual(rowColors([1]), FOUR);
// A colour outside the four is added, so it can be seen as the one set.
assert.deepEqual(rowColors([8, 8]), [...FOUR, 8]);
// Mixed colours add nothing; a colour of the font's own has its own square.
assert.deepEqual(rowColors([8, 9]), FOUR);
assert.deepEqual(rowColors([[1, 2, 3, 255]]), FOUR);
console.log("colorRow: ok");
