import test from "node:test";
import assert from "node:assert/strict";
import { staticHtml } from "./design-static.mjs";

test("keeps the artboard's markup, drops its scripts, shows the logo", () => {
  const out = staticHtml('<script src="./support.js"></script><x-dc><helmet><style>body{margin:0}</style></helmet><img src="/_blob/abc" alt="Kernest"></x-dc><script>bad()</script>', "data:logo");
  assert.match(out, /body\{margin:0\}/);
  assert.match(out, /src="data:logo"/);
  assert.doesNotMatch(out, /script|helmet|_blob/);
});

test("says so when a file is not an artboard", () => {
  assert.throws(() => staticHtml("<html></html>", "data:logo"), /x-dc/);
});
