import { test } from "node:test";
import assert from "node:assert/strict";
import { duplicateInstance, moveItem, newInstance } from "../src/lib/projectList.ts";

test("a duplicate gets the next free number and its own copy of the location", () => {
  const list = [{ name: "Bold", location: { wght: 700 } }, { name: "Bold 2", location: { wght: 700 } }];
  const copy = duplicateInstance(list, list[0]);
  assert.equal(copy.name, "Bold 3");
  copy.location.wght = 1;
  assert.equal(list[0].location.wght, 700);
  // A duplicate of "Bold 2" is "Bold 3" too, not "Bold 2 2".
  assert.equal(duplicateInstance(list, list[1]).name, "Bold 3");
  // Another family's instance doesn't block the name.
  assert.equal(duplicateInstance([{ name: "X 2", familyName: "Other", location: {} }], { name: "X", location: {} }).name, "X 2");
});

test("a new instance sits at the axes' defaults with a free name", () => {
  const axes = [{ tag: "wght", default: 400 }, { tag: "wdth", default: 100 }];
  assert.deepEqual(newInstance([], axes), { name: "Regular", location: { wght: 400, wdth: 100 } });
  assert.equal(newInstance([{ name: "Regular", location: {} }, { name: "Regular 2", location: {} }], axes).name, "Regular 3");
});

test("moving clamps at the ends and leaves the input alone", () => {
  const list = ["a", "b", "c"];
  assert.deepEqual(moveItem(list, 0, 1), ["b", "a", "c"]);
  assert.deepEqual(moveItem(list, 2, 1), list);
  assert.deepEqual(moveItem(list, 1, -5), ["b", "a", "c"]);
  assert.deepEqual(list, ["a", "b", "c"]);
});
