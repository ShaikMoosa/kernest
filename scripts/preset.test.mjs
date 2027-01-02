import { test } from "node:test";
import assert from "node:assert/strict";
import { keysFor, loadPreset, savePreset, settlePreset } from "../src/lib/preset.ts";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
globalThis.window = { dispatchEvent: () => true };

test("a new user starts on Figma keys, an existing one keeps Kernest's", () => {
  store.clear(); settlePreset(false); assert.equal(loadPreset(), "figma");
  store.clear(); settlePreset(true); assert.equal(loadPreset(), "kernest");
  savePreset("glyphs"); settlePreset(false); assert.equal(loadPreset(), "glyphs");
});

test("a tool's key comes from the preset until it is changed by hand", () => {
  assert.equal(keysFor("tool-rect", "figma", {}), "R");
  assert.equal(keysFor("tool-rect", "kernest", {}), "F");
  assert.equal(keysFor("tool-ellipse", "kernest", {}), "Shift+E");
  assert.equal(keysFor("tool-rect", "figma", { "tool-rect": "Q" }), "Q");
  assert.equal(keysFor("tool-rect", "figma", { "tool-rect": "none" }), "");
  assert.equal(keysFor("next-letter", "figma", {}), "PageDown");
});
