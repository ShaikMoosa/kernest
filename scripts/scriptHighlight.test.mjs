import { test } from "node:test";
import assert from "node:assert/strict";
import { highlight } from "../src/lib/scriptHighlight.ts";

test("the colouring keeps every character and knows comments from strings", () => {
  const code = 'for g in x:  # "not a string"\n    print("# not a comment", 10)\n"""open';
  const pieces = highlight(code);
  assert.equal(pieces.map((p) => p.text).join(""), code);
  const of = (kind) => pieces.filter((p) => p.kind === kind).map((p) => p.text);
  assert.deepEqual(of("keyword"), ["for", "in"]);
  assert.deepEqual(of("comment"), ['# "not a string"']);
  assert.deepEqual(of("string"), ['"# not a comment"', '"""open']);
  assert.deepEqual(of("number"), ["10"]);
});
