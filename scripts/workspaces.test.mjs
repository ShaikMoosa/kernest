import test from "node:test";
import assert from "node:assert/strict";
import { glyphToDraw, workspaceOf } from "../src/lib/workspaces.ts";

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
