import { test } from "node:test";
import assert from "node:assert/strict";
import { fileStem, imageDropPlan, isImageDrop } from "../src/lib/imageDrop.ts";

test("only all-picture drops are image drops", () => {
  assert.equal(isImageDrop(["C:\\scans\\a.png", "C:/scans/b.JPG"]), true);
  assert.equal(isImageDrop(["C:/scans/a.png", "C:/fonts/My.glyphs"]), false);
  assert.equal(isImageDrop([]), false);
  // Unsupported picture types still count, so they're reported rather than "opened".
  assert.equal(isImageDrop(["C:/scans/a.tif"]), true);
});

test("stems drop only the last extension, after either slash", () => {
  assert.equal(fileStem("C:\\scans\\a.ss01.png"), "a.ss01");
  assert.equal(fileStem("/tmp/a.png"), "a");
  assert.equal(fileStem(".png"), ".png");
});

test("files go to the glyph they're named after", () => {
  const plan = imageDropPlan(["C:/s/a.png", "C:/s/b.png"], ["a", "b", "c"], "c");
  assert.deepEqual(plan.drops, [{ glyph: "a", file: "C:/s/a.png" }, { glyph: "b", file: "C:/s/b.png" }]);
  assert.deepEqual(plan.unmatched, []);
});

test("one unnamed file goes to the cell under the pointer", () => {
  const plan = imageDropPlan(["C:/s/a.png", "C:/s/scan 3.png"], ["a", "c"], "c");
  assert.deepEqual(plan.drops, [{ glyph: "a", file: "C:/s/a.png" }, { glyph: "c", file: "C:/s/scan 3.png" }]);
  assert.deepEqual(plan.unmatched, []);
});

test("several unnamed files, or no cell, are left unmatched", () => {
  assert.deepEqual(imageDropPlan(["C:/s/x.png", "C:/s/y.png"], ["c"], "c").unmatched, ["C:/s/x.png", "C:/s/y.png"]);
  assert.deepEqual(imageDropPlan(["C:/s/x.png"], ["c"], null).unmatched, ["C:/s/x.png"]);
  // A target that isn't a glyph (stale) doesn't take it either.
  assert.deepEqual(imageDropPlan(["C:/s/x.png"], ["c"], "gone").unmatched, ["C:/s/x.png"]);
});

test("SVG, PDF and EPS drops are outline drops", async () => {
  const { isVectorDrop } = await import("../src/lib/imageDrop.ts");
  assert.equal(isVectorDrop(["C:/a/logo.PDF", "C:/a/b.svg", "C:/a/c.eps"]), true);
  assert.equal(isVectorDrop(["C:/a/logo.pdf", "C:/a/scan.png"]), false);
  assert.equal(isVectorDrop([]), false);
});
