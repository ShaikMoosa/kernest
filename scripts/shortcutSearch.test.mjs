import { test } from "node:test";
import assert from "node:assert/strict";
import { rowMatches, sameKeys, searchKeys } from "../src/lib/shortcuts.ts";

const press = (key, mods = {}) => searchKeys({ key, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
const row = { label: "Export", where: "With a font open", current: "Ctrl+E" };

test("a combination or a key that types nothing is searched for", () => {
  assert.equal(press("e", { ctrlKey: true }), "Ctrl+E");
  assert.equal(press("PageDown"), "PageDown");
  assert.equal(press("F11"), "F11");
});

test("typing, editing keys and AltGr are left to the search box", () => {
  assert.equal(press("e"), null);
  assert.equal(press("Backspace"), null);
  assert.equal(press("@", { ctrlKey: true, altKey: true, getModifierState: () => true }), null);
});

test("keys are compared however they are written", () => {
  assert.ok(sameKeys("Ctrl+Shift+A", "shift+ctrl+a"));
  assert.ok(!sameKeys("Ctrl+A", "Ctrl+Shift+A"));
  assert.ok(!sameKeys("", ""));
});

test("one character is a key, more is a name, a place or keys", () => {
  assert.ok(rowMatches(row, "e"));
  assert.ok(!rowMatches(row, "x"));
  assert.ok(rowMatches(row, "expo"));
  assert.ok(rowMatches(row, "font open"));
  assert.ok(rowMatches(row, "ctrl+"));
});
