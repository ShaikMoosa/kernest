// Search by meaning (SMO-541).
import test from "node:test";
import assert from "node:assert/strict";
import { meant, namedBy } from "../src/lib/meaning.ts";

const intents = [
  { words: "bold bolder thick weight", why: "bold", targets: [] },
  { words: "space gap kern", why: "space", targets: [] },
  { words: "粗 加粗 字重", why: "粗", targets: [] },
  { words: "عريض وزن", why: "عريض", targets: [] },
];
const filler = "how do i make the letters";
const found = (query) => meant(intents, query, filler).map((i) => i.why);

test("everyday words find what they mean, whatever else is asked", () => {
  assert.deepEqual(found("How do I make the letters bolder?"), ["bold"]);
  assert.deepEqual(found("thic"), ["bold"]);
  assert.deepEqual(found("kerned"), ["space"]);
  assert.deepEqual(found("thickest"), ["bold"]);
  assert.deepEqual(found("bold n"), ["bold"]);
});

test("every word that carries meaning has to fit", () => {
  assert.deepEqual(found("bold banana"), []);
  assert.deepEqual(found("how do i"), []);
  assert.deepEqual(found("a"), []);
  assert.deepEqual(found("B"), []);
  assert.deepEqual(found(""), []);
});

test("endings and accents left out don't matter", () => {
  const spanish = [{ words: "apretado márgen", why: "space", targets: [] }];
  const asked = (query) => meant(spanish, query, "como pongo").length;
  assert.equal(asked("¿cómo pongo apretadas?"), 1);
  assert.equal(asked("margenes"), 1);
});

test("Arabic keeps its hamza", () => {
  const arabic = [{ words: "اسم", why: "name", targets: [] }, { words: "أسمك", why: "bold", targets: [] }];
  assert.deepEqual(meant(arabic, "أسمك", "").map((i) => i.why), ["bold"]);
});

test("Chinese needs no spaces, and Arabic keeps its article", () => {
  assert.deepEqual(found("怎么把字母加粗"), ["粗"]);
  assert.deepEqual(found("العريض"), ["عريض"]);
});

test("a command's own name is told from its meaning", () => {
  assert.ok(namedBy("Import…", "import"));
  assert.ok(namedBy("Theme: Light", "theme: li"));
  assert.ok(namedBy("Cut", " cut "));
  assert.ok(!namedBy("Offset Curve…", "bold"));
  assert.ok(!namedBy("Theme: Dark", "dark"));
  assert.ok(!namedBy("Cut", ""));
});
