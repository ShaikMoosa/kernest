import test from "node:test";
import assert from "node:assert/strict";
import { COLUMNS, charText, formatLastChange, gridTemplate, isShown, parsePrefs, setWidth, sortGlyphs, tableWidth, toggleColumn, visibleColumns, moveColumn, parseNewPrefs } from "../src/lib/listColumns.ts";

const glyph = (name, extra = {}) => ({
  name, unicode: null, unicodes: [], character: null, category: "Letter", subcategory: "", script: "Latin",
  export: true, width: 500, lsb: 50, rsb: 50, leftGroup: null, rightGroup: null, tags: [], svg: "", compatible: true, ...extra,
});
const names = (list) => list.map((g) => g.name);

test("the new columns start hidden; Glyph and Name can't be hidden", () => {
  const prefs = parsePrefs(null);
  const keys = visibleColumns(prefs).map((c) => c.key);
  for (const k of ["lsbKey", "rsbKey", "widthKey", "note", "lastChange"]) assert.ok(!keys.includes(k), k);
  for (const k of ["glyph", "name", "unicode", "leftGroup", "rightGroup", "export", "colorLabel"]) assert.ok(keys.includes(k), k);
  assert.equal(toggleColumn(prefs, "name"), prefs);
  assert.equal(isShown(toggleColumn(prefs, "name"), "name"), true);
});

test("toggling shows and hides a column, in the table's own order", () => {
  let prefs = toggleColumn(parsePrefs(null), "note");
  assert.equal(isShown(prefs, "note"), true);
  const keys = visibleColumns(prefs).map((c) => c.key);
  assert.ok(keys.indexOf("note") > keys.indexOf("export") && keys.indexOf("note") < keys.indexOf("tags"));
  prefs = toggleColumn(prefs, "leftGroup");
  assert.equal(isShown(prefs, "leftGroup"), false);
});

test("stored preferences survive a round trip and junk is dropped", () => {
  let prefs = toggleColumn(parsePrefs(null), "lastChange");
  prefs = setWidth(prefs, "name", 220);
  const back = parsePrefs(JSON.stringify(prefs));
  assert.deepEqual(back, prefs);
  assert.deepEqual(parsePrefs("not json"), { shown: {}, widths: {} });
  assert.deepEqual(parsePrefs(JSON.stringify({ shown: { bogus: true, name: false, note: "yes" }, widths: { tags: "wide", unicode: 5 } })), { shown: {}, widths: { unicode: 40 } });
});

test("widths are clamped, reset, and drive the grid template and table width", () => {
  let prefs = setWidth(parsePrefs(null), "name", 9999);
  assert.equal(prefs.widths.name, 600);
  prefs = setWidth(prefs, "name", null);
  assert.equal(prefs.widths.name, undefined);
  prefs = setWidth(setWidth(prefs, "glyph", 80), "name", 150);
  const cols = visibleColumns(prefs);
  const tpl = gridTemplate(cols, prefs);
  assert.match(tpl, /^80px /);
  assert.match(tpl, / minmax\(\d+px, 1fr\)$/);
  const sum = cols.reduce((s, c) => s + (prefs.widths[c.key] ?? c.width), 0);
  assert.equal(tableWidth(cols, prefs), sum + 12 * (cols.length + 1));
});

test("sorting by Left group orders glyphs by group, empty groups last", () => {
  const list = [glyph("o", { leftGroup: "o" }), glyph("x"), glyph("H", { leftGroup: "H" }), glyph("n", { leftGroup: "H" })];
  assert.deepEqual(names(sortGlyphs(list, "leftGroup", 1)), ["H", "n", "o", "x"]);
  assert.deepEqual(names(sortGlyphs(list, "leftGroup", -1)), ["o", "H", "n", "x"]);
});

test("metric keys, notes and last change sort; numbers sort as numbers", () => {
  const list = [
    glyph("a", { metricsKeys: { left: "=o" }, note: "b note", lastChange: "2026-12-08T09:00:00Z", lsb: 120 }),
    glyph("b", { metricsKeys: { left: "=n" }, lastChange: "2025-01-01T00:00:00Z", lsb: 9 }),
    glyph("c", { note: "a note", lsb: null }),
  ];
  assert.deepEqual(names(sortGlyphs(list, "lsbKey", 1)), ["b", "a", "c"]);
  assert.deepEqual(names(sortGlyphs(list, "note", 1)), ["c", "a", "b"]);
  assert.deepEqual(names(sortGlyphs(list, "lastChange", -1)), ["a", "b", "c"]);
  assert.deepEqual(names(sortGlyphs(list, "lsb", 1)), ["b", "a", "c"]);
});

test("every column sorts without throwing", () => {
  const list = [glyph("a"), glyph("b", { colorLabel: 3, tags: ["x"] })];
  for (const c of COLUMNS) assert.equal(sortGlyphs(list, c.key, 1).length, 2, c.key);
});

test("last change shows as a local date, or a dash", () => {
  assert.equal(formatLastChange(undefined), "—");
  assert.equal(formatLastChange("garbage"), "—");
  const s = formatLastChange("2026-12-08T09:30:00Z", "en-GB");
  assert.match(s, /2026/);
  assert.match(s, /Dec/);
});

test("ID, Char and Components start hidden and can be turned on", () => {
  const prefs = parsePrefs(null);
  const hidden = visibleColumns(prefs).map((c) => c.key);
  for (const k of ["id", "char", "components"]) assert.ok(!hidden.includes(k), k);
  const on = ["id", "char", "components"].reduce((p, k) => toggleColumn(p, k), prefs);
  assert.deepEqual(visibleColumns(on).map((c) => c.key).slice(0, 5), ["glyph", "name", "id", "char", "components"]);
});

test("ID sorts as a number, so id 11 comes after id 2", () => {
  const list = [glyph("b", { glyphId: 7 }), glyph("a", { glyphId: 2 }), glyph("c", { glyphId: 11 })];
  assert.deepEqual(names(sortGlyphs(list, "id", 1)), ["a", "b", "c"]);
  assert.deepEqual(names(sortGlyphs(list, "id", -1)), ["c", "b", "a"]);
});

test("Char sorts by the character and leaves unencoded glyphs last", () => {
  const list = [glyph("z", { character: "z" }), glyph("unencoded"), glyph("a", { character: "a" })];
  assert.deepEqual(names(sortGlyphs(list, "char", 1)), ["a", "z", "unencoded"]);
  assert.deepEqual(names(sortGlyphs(list, "char", -1)), ["z", "a", "unencoded"]);
});

test("Components sort by the first component, keeping the same base together", () => {
  const list = [
    glyph("bbar", { components: ["b"] }),
    glyph("Aacute", { components: ["A", "acutecomb"] }),
    glyph("plain"),
    glyph("Agrave", { components: ["A", "gravecomb"] }),
  ];
  assert.deepEqual(names(sortGlyphs(list, "components", 1)), ["Aacute", "Agrave", "bbar", "plain"]);
  assert.deepEqual(names(sortGlyphs(list, "components", -1)), ["bbar", "Aacute", "Agrave", "plain"]);
});

test("a combining mark is shown on a dotted circle; unencoded glyphs show nothing", () => {
  assert.equal(charText("a"), "a");
  assert.equal(charText("́"), "◌́");
  assert.equal(charText(null), "");
  assert.equal(charText(undefined), "");
});

test("a dragged column lands where it was dropped, and the choice is kept", () => {
  let prefs = parsePrefs(null);
  const names = () => visibleColumns(prefs).map((c) => c.key);
  assert.deepEqual(names().slice(0, 3), ["glyph", "name", "colorLabel"]);
  prefs = moveColumn(prefs, "unicode", "name");
  assert.deepEqual(names().slice(0, 3), ["glyph", "unicode", "name"]);
  assert.deepEqual(moveColumn(prefs, "glyph", "tags"), prefs);
  assert.deepEqual(names(), visibleColumns(parsePrefs(JSON.stringify(prefs))).map((c) => c.key));
  assert.deepEqual(visibleColumns(parsePrefs(JSON.stringify({ order: ["nope", "tags"] }))).map((c) => c.key).slice(0, 3), ["glyph", "tags", "name"]);
});

// SMO-535: the new layout has its own starting columns, and keeps what the user changes.
const keys = (p) => visibleColumns(p).map((c) => c.key);
assert.deepEqual(keys(parseNewPrefs(null)), ["glyph", "name", "unicode", "width", "lsb", "rsb", "groups", "state", "export"]);
assert.ok(keys(parseNewPrefs(JSON.stringify(toggleColumn(parseNewPrefs(null), "tags")))).includes("tags"));
assert.ok(!keys(parsePrefs(null)).includes("groups"));

test("the starting columns are the drawn ones, Name takes the spare room, and they fit 908 px", () => {
  const prefs = parseNewPrefs(null);
  const cols = visibleColumns(prefs);
  assert.equal(gridTemplate(cols, prefs), "34px minmax(150px, 1fr) 80px 70px 60px 60px 90px 80px 60px");
  // The columns, the 12 px between them and the row's 12 px at each end.
  assert.equal(tableWidth(cols, prefs), 804);
  // Once the user sizes Name, the last column takes the spare room.
  assert.match(gridTemplate(cols, setWidth(prefs, "name", 220)), /^34px 220px .* minmax\(60px, 1fr\)$/);
  // Widths stored before, and never changed by the user, follow the drawing too.
  const before = JSON.stringify({ shown: {}, widths: { name: 200, unicode: 90, width: 80, lsb: 70, rsb: 70 } });
  assert.deepEqual(parseNewPrefs(before).widths, {});
  assert.deepEqual(parseNewPrefs(JSON.stringify({ widths: { name: 260 } })).widths, { name: 260 });
});
