import test from "node:test";
import assert from "node:assert/strict";
import { allSamples, DEFAULT_GROUPS, parseGroups, sampleText, stepSample } from "../src/lib/samples.ts";

test("groups are read back, and anything unreadable gives the defaults", () => {
  const own = [{ name: "Mine", strings: ["abc"] }];
  assert.deepEqual(parseGroups(JSON.stringify(own), null), own);
  for (const raw of [null, "nope", "[]", '[{"name":1}]']) assert.equal(parseGroups(raw, null), DEFAULT_GROUPS);
});

test("strings added to the old flat list are kept as a group", () => {
  const got = parseGroups(null, JSON.stringify(["Hamburgefontsiv", "my words"]));
  assert.deepEqual(got.at(-1), { name: "My strings", strings: ["my words"] });
  assert.equal(parseGroups(null, JSON.stringify(["Hamburgefontsiv"])), DEFAULT_GROUPS);
});

test("next and previous step through every group and wrap", () => {
  const list = allSamples([{ name: "a", strings: ["1", "2"] }, { name: "b", strings: ["3"] }]);
  assert.equal(stepSample(list, "2", 1), "3");
  assert.equal(stepSample(list, "3", 1), "1");
  assert.equal(stepSample(list, "1", -1), "3");
  assert.equal(stepSample(list, "typed", 1), "1");
  assert.equal(stepSample(list, "typed", -1), "3");
  assert.equal(stepSample([], "typed", 1), "typed");
});

test("glyph codes become characters for plain text", () => {
  const chars = new Map([["n", "n"], ["eacute", "é"]]);
  assert.equal(sampleText("nn/Placeholder nn", chars, "eacute"), "nnénn");
  assert.equal(sampleText("nn/Placeholder nn", chars, null), "nnnn");
  assert.equal(sampleText("/n/eacute/H x\\ny", chars, null), "néHx\ny");
  assert.equal(sampleText("a/a.ss01 b", chars, null), "ab");
});
