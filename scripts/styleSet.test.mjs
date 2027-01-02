import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonGives, samePlace, setButtonGives, styleValue, suggestStyles } from "../src/lib/styleSet.ts";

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

const styles = () => ["Regular", "Italic", "Bold", "Bold Italic", "Black"].map((name) => ({ name, location: {}, export: true }));
const links = (list) => Object.fromEntries(list.flatMap((i) => (i.styleLink ? [[i.name, `${i.styleLink.bold ? "b" : ""}${i.styleLink.italic ? "i" : ""} of ${i.styleLink.base}`]] : [])));

test("the Bold and Italic buttons link other styles to the one picked", () => {
  let list = setButtonGives(styles(), 0, "bold", 2);
  list = setButtonGives(list, 0, "italic", 1);
  assert.deepEqual(links(list), { Bold: "b of Regular", Italic: "i of Regular" });
  assert.deepEqual(buttonGives(list, 0, "bold"), { value: 2, fixed: false });
  assert.deepEqual(links(setButtonGives(list, 0, "bold", 4)), { Black: "b of Regular", Italic: "i of Regular" });
  assert.deepEqual(links(setButtonGives(list, 0, "bold", -1)), { Italic: "i of Regular" });
});

test("on an italic the Bold button gives the bold italic, and its own button is set", () => {
  const list = setButtonGives(setButtonGives(styles(), 0, "italic", 1), 1, "bold", 3);
  assert.deepEqual(links(list), { Italic: "i of Regular", "Bold Italic": "bi of Regular" });
  assert.deepEqual(buttonGives(list, 1, "bold"), { value: 3, fixed: false });
  assert.deepEqual(buttonGives(list, 1, "italic"), { value: -1, fixed: true });
});

test("a link with no base is the Regular's", () => {
  const list = styles();
  list[2].styleLink = { bold: true, italic: false, base: "" };
  assert.deepEqual(buttonGives(list, 0, "bold"), { value: 2, fixed: false });
});
