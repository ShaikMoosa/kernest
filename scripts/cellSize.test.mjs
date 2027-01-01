// The grid's Size slider: the default sits in the middle, the ends are unchanged.
import assert from "node:assert/strict";
import { DEFAULT_CELL, MAX_CELL, MIN_CELL, sizeToSlider, sliderToSize } from "../src/lib/cellSize.ts";

assert.equal(DEFAULT_CELL, 100);
assert.deepEqual([sliderToSize(0), sliderToSize(50), sliderToSize(100)], [MIN_CELL, DEFAULT_CELL, MAX_CELL]);
assert.deepEqual([sizeToSlider(MIN_CELL), sizeToSlider(DEFAULT_CELL), sizeToSlider(MAX_CELL)], [0, 50, 100]);
// A saved size keeps its place: reading the slider back gives about the same size.
for (const size of [64, 84, 116, 196, 256]) assert.ok(Math.abs(sliderToSize(sizeToSlider(size)) - size) <= 2, `${size}`);
console.log("cellSize: ok");
