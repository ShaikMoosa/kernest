import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPreset, savePreset, settlePreset } from "../src/lib/preset.ts";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
globalThis.window = { dispatchEvent: () => true };

test("a new user starts on Figma keys, an existing one keeps Kernest's", () => {
  store.clear(); settlePreset(false); assert.equal(loadPreset(), "figma");
  store.clear(); settlePreset(true); assert.equal(loadPreset(), "kernest");
  savePreset("glyphs"); settlePreset(false); assert.equal(loadPreset(), "glyphs");
});
