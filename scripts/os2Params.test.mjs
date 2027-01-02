// Font Info's fsType checkboxes (SMO-27, Glyphs Handbook 6.1.6).
import test from "node:test";
import assert from "node:assert/strict";
import { CHINESE_CODE_PAGES, OS2_PARAMS, embedding, fsTypeBits, toggleFsType, withCodePages, withEmbedding } from "../src/lib/os2Params.ts";

test("fsType values read as bit numbers", () => {
  assert.deepEqual(fsTypeBits("()"), []);
  assert.deepEqual(fsTypeBits("(2)"), [2]);
  assert.deepEqual(fsTypeBits("(\n2,\n8\n)"), [2, 8]);
});

test("bits 1, 2 and 3 exclude each other; 8 and 9 combine", () => {
  assert.equal(toggleFsType("()", 2, true), "(2)");
  assert.equal(toggleFsType("(2)", 3, true), "(3)", "editable replaces preview & print");
  assert.equal(toggleFsType("(3)", 8, true), "(3, 8)");
  assert.equal(toggleFsType("(3, 8)", 1, true), "(1, 8)");
  assert.equal(toggleFsType("(1, 8)", 8, false), "(1)");
  assert.equal(toggleFsType("(1)", 1, false), "()", "nothing left: installable");
});

test("every OS/2 parameter offered has a starting value Kernest accepts", () => {
  const names = OS2_PARAMS.map(([n]) => n);
  assert.equal(new Set(names).size, names.length);
  assert.equal(names.length, 15);
  for (const [name, value] of OS2_PARAMS) assert.ok(value.length > 0, name);
});

// Issue 236: the presets for a Chinese font's code pages.
test("a code page preset replaces the one set, and keeps the other parameters", () => {
  const panose = { name: "panose", value: "(2)" };
  const [simplified, traditional, both] = CHINESE_CODE_PAGES.map(([value]) => value);
  assert.deepEqual([simplified, traditional, both], ["(1252, 936)", "(1252, 950)", "(1252, 936, 950)"]);
  const once = withCodePages([panose], simplified);
  assert.deepEqual(once, [panose, { name: "codePageRanges", value: simplified }]);
  assert.deepEqual(withCodePages(once, both), [panose, { name: "codePageRanges", value: both }]);
});
test("embedding reads and writes fsType, keeping the other bits and parameters", () => {
  assert.equal(embedding([]), 0);
  assert.equal(embedding([{ name: "fsType", value: "(2, 8)" }]), 2);
  assert.equal(embedding([{ name: "fsType", value: "(1)", disabled: true }]), 0);
  assert.deepEqual(withEmbedding([{ name: "panose", value: "()" }], 2), [{ name: "panose", value: "()" }, { name: "fsType", value: "(2)", disabled: false }]);
  assert.deepEqual(withEmbedding([{ name: "fsType", value: "(2, 8)" }], 3), [{ name: "fsType", value: "(3, 8)" }]);
  assert.deepEqual(withEmbedding([{ name: "fsType", value: "(1)" }], 0), []);
});
