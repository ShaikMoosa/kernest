// Colours on the Colour palettes page are named from the colour itself (D22).
import test from "node:test";
import assert from "node:assert/strict";
import { colourName } from "../src/lib/colourNames.ts";

test("names the drawn colours", () => {
  const cases = { "#f5b301": "Yellow", "#f0603f": "Coral", "#1d1b4b": "Navy", "#35b58a": "Green", "#ffffff": "White", "#000000ff": "Black" };
  for (const [hex, name] of Object.entries(cases)) assert.equal(colourName(hex), name, hex);
});

test("names the rest of the circle and the greys", () => {
  const cases = { "#e63946": "Red", "#ff8800": "Orange", "#14b8a6": "Teal", "#2563eb": "Blue", "#8b5cf6": "Purple", "#ec4899": "Pink", "#7c4a1e": "Brown", "#808080ff": "Grey" };
  for (const [hex, name] of Object.entries(cases)) assert.equal(colourName(hex), name, hex);
});
