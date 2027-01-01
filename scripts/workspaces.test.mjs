import test from "node:test";
import assert from "node:assert/strict";
import { glyphToDraw, stripTabs, tabAfterClose, workspaceOf } from "../src/lib/workspaces.ts";

test("every screen belongs to a workspace", () => {
  assert.equal(workspaceOf(null, false, "general"), "glyphs");
  assert.equal(workspaceOf("text:1", true, "general"), "draw");
  assert.equal(workspaceOf("text:1", false, "general"), "space");
  assert.equal(workspaceOf("kerning", false, "general"), "space");
  assert.equal(workspaceOf("info", false, "masters"), "masters");
  assert.equal(workspaceOf("info", false, "exports"), "font");
  assert.equal(workspaceOf("settings", false, "general"), null);
});

test("Draw picks the selected glyph, else n, else the first", () => {
  assert.equal(glyphToDraw(["o", "a"], ["a", "n", "o"]), "o");
  assert.equal(glyphToDraw(["gone"], ["a", "n"]), "n");
  assert.equal(glyphToDraw([], ["a", "b"]), "a");
  assert.equal(glyphToDraw([], []), undefined);
});

test("the bar holds glyph and text tabs, not pages", () => {
  assert.deepEqual(stripTabs(["text:1", "settings", "info", "text:2", "kerning", "export"]), ["text:1", "text:2"]);
});

test("closing a tab never jumps to a page", () => {
  assert.equal(tabAfterClose(["text:1", "help", "text:2"], "text:1"), "text:2");
  assert.equal(tabAfterClose(["text:1", "text:2", "help"], "text:2"), "text:1");
  assert.equal(tabAfterClose(["help", "text:1"], "text:1"), null);
});

test("closing a page goes back to the tab before it, never to another page", () => {
  assert.equal(tabAfterClose(["text:1", "text:2", "info", "settings"], "settings"), "text:2");
  assert.equal(tabAfterClose(["info", "settings"], "settings"), null);
});
