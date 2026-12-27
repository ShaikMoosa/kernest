import assert from "node:assert/strict";
import { test } from "node:test";
import { READABLE, contrast, rgba } from "../src/lib/contrast.ts";

test("reads colours with and without opacity", () => {
  assert.deepEqual(rgba("#ff8000"), [255, 128, 0, 1]);
  assert.equal(rgba("#00000080")[3], 128 / 255);
});

test("black on white is 21 to 1, either way round", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(Math.round(contrast("#ffffff", "#000000")), 21);
  assert.equal(contrast("#ffffff", "#ffffff"), 1);
});

test("yellow is hard to read on white and fine on dark", () => {
  assert.ok(contrast("#f5b301", "#ffffff") < READABLE);
  assert.ok(contrast("#f5b301", "#17191f") > READABLE);
});

test("a see-through colour is judged as it looks", () => {
  assert.equal(contrast("#00000000", "#ffffff"), 1);
});
