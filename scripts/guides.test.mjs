// Run with: node scripts/guides.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { guideAngle, guideShows } from "../src/lib/guides.ts";

test("a guide shows in the glyphs it names", () => {
  assert.equal(guideShows(undefined, "a"), true);
  assert.equal(guideShows("a b", "b"), true);
  assert.equal(guideShows("a b", "c"), false);
  assert.equal(guideShows("*.sc", "a.sc"), true);
  assert.equal(guideShows("a*", "b"), false);
  assert.equal(guideShows("a*a", "a"), false);
});

test("a dragged guide turns to the pointer", () => {
  assert.equal(guideAngle({ x: 0, y: 0 }, { x: 10, y: 10 }, false), 45);
  assert.equal(guideAngle({ x: 0, y: 0 }, { x: -10, y: -10 }, false), 45);
  assert.equal(guideAngle({ x: 0, y: 0 }, { x: 10, y: 4 }, true), 15);
});
