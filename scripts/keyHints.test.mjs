import { test } from "node:test";
import assert from "node:assert/strict";
import { countClick, loadHints, saveHints } from "../src/lib/keyHints.ts";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
globalThis.window = { dispatchEvent: () => true };

test("a key is suggested once, after the third click", () => {
  assert.deepEqual([1, 2, 3, 4, 6].map(() => countClick("tool-pen")), [false, false, true, false, false]);
  assert.equal(countClick("tool-knife"), false);
});

test("both switches start on and are kept", () => {
  assert.deepEqual(loadHints(), { showKeys: true, remind: true });
  saveHints({ showKeys: false, remind: true });
  assert.deepEqual(loadHints(), { showKeys: false, remind: true });
});
