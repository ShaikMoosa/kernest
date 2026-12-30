// Every answer search by meaning can give has to exist (SMO-541).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handbookPages } from "../src/lib/search.ts";
import { meant } from "../src/lib/meaning.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const intents = read("src/lib/intents.ts");
const targets = (kind, pattern) => [...new Set([...intents.matchAll(pattern)].map((m) => m[1]))].map((name) => [kind, name]);

test("commands, places and Handbook pages in the word list are real", () => {
  const menus = read("src/menus.ts");
  const app = read("src/App.tsx");
  const anchors = new Set(handbookPages(read("docs/HANDBOOK.md")).map((p) => p.anchor));
  const all = [
    ...targets("command", /command: t\("([^"]+)"\)/g),
    ...targets("place", /place: "([^"]+)"/g),
    ...targets("help", /help: "([^"]+)"/g),
  ];
  assert.ok(all.length > 40, `${all.length} targets`);
  const missing = all.filter(([kind, name]) => {
    if (kind === "help") return !anchors.has(name);
    if (kind === "place") return !new RegExp(`\\b${name}: \\{ label:`).test(app);
    // Named for one glyph or several.
    if (name === "Remove Glyph") return !menus.includes(`t("${name}")`);
    // A submenu's own label can't be chosen.
    return !menus.includes(`label: t("${name}"),`) || menus.includes(`label: t("${name}"), submenu`);
  });
  assert.deepEqual(missing, []);
});

test("the old words for Remove Overlap still find it", () => {
  const words = intents.match(/words: t\("(merge [^"]+)"\)/)[1];
  const found = meant([{ words, why: "", targets: [] }], "join shapes", "");
  assert.equal(found.length, 1);
});
