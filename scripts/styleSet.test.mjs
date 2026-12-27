import assert from "node:assert/strict";
import { test } from "node:test";
import { samePlace, styleValue, suggestStyles } from "../src/lib/styleSet.ts";

const weight = { tag: "wght", name: "Weight", min: 300, default: 400, max: 700 };
const italic = { tag: "ital", name: "Italic", min: 0, default: 0, max: 1 };

test("suggests the standard weights the axis reaches", () => {
  assert.deepEqual(suggestStyles([weight], []).map((i) => i.name), ["Light", "Regular", "Medium", "SemiBold", "Bold"]);
});

test("leaves out styles the font already has, by place or by name", () => {
  const have = [{ name: "Book", location: { wght: 400 } }, { name: "Bold", location: { wght: 650 } }];
  assert.deepEqual(suggestStyles([weight], have).map((i) => i.name), ["Light", "Medium", "SemiBold"]);
});

test("adds italics with an italic axis, in design space", () => {
  const mapped = { ...weight, map: [[300, 30], [400, 40], [700, 90]] };
  const made = suggestStyles([mapped, italic], []);
  assert.equal(made.length, 10);
  assert.deepEqual(made[6], { name: "Italic", location: { wght: 40, ital: 1 }, export: true });
  assert.equal(styleValue([mapped, italic], made[6], "wght"), 400);
});

test("a place that doesn't name an axis is at its default", () => {
  assert.ok(samePlace([weight], {}, { wght: 400 }));
  assert.ok(!samePlace([weight], {}, { wght: 700 }));
});

test("suggests nothing without a weight axis", () => {
  assert.deepEqual(suggestStyles([italic], []), []);
  assert.equal(styleValue([italic], { name: "A", location: {} }, "wght"), null);
});
