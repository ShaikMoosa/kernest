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

test("an artboard that links a stylesheet gets the app's own styles", () => {
  const source = '<head><link rel="stylesheet" href="/_blob/css"></head><x-dc><div class="logo"></div></x-dc>';
  assert.match(staticHtml(source, "data:logo", ".logo{width:64px}"), /\.logo\{width:64px\}/);
  assert.doesNotMatch(staticHtml('<x-dc><div></div></x-dc>', "data:logo", ".logo{width:64px}"), /64px/);
});
