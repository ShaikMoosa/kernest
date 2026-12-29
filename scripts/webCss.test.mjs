import assert from "node:assert/strict";
import { test } from "node:test";
import { webCss } from "../src/lib/webCss.ts";

const face = (file, weight = "400", italic = false) => ({ file, family: "Ada's Sans", weight, italic });

test("a WOFF2 and a WOFF of one style share a rule, WOFF2 first", () => {
  const css = webCss([face("web/A-Bold.woff", "400"), face("web/A-Bold.woff2", "700")]);
  assert.equal(css.match(/@font-face/g).length, 1);
  assert.ok(css.indexOf("A-Bold.woff2") < css.indexOf("A-Bold.woff')"));
  assert.match(css, /font-weight: 700;/);
  assert.match(css, /font-family: 'Ada\\'s Sans';/);
});

test("each style has its own rule, with its weight and slant", () => {
  const css = webCss([face("A.woff2"), face("A-Italic.woff2", "100 900", true)]);
  assert.equal(css.match(/@font-face/g).length, 2);
  assert.match(css, /font-weight: 100 900;\n  font-style: italic;/);
  assert.equal(webCss([]), "");
});
