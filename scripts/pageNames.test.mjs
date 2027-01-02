// Messages that send someone to a Font page use the name it has now.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const PAGES = ["Details", "Heights and lines", "Styles", "Features", "Colour palettes", "Notes", "Font tech", "Glyph order", "Masters and axes"];

test("messages name Font pages that exist", () => {
  const src = new URL("../src/", import.meta.url);
  const wrong = readdirSync(src, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("locales"))
    .flatMap((f) => [...readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8").matchAll(/\btn?\(\s*"[^"]*?(Font [Ss]ettings › [^"]*)"/g)]
      .map((m) => m[1]))
    .filter((ref) => !PAGES.some((p) => ref.slice(ref.indexOf("›") + 2).startsWith(p)));
  assert.deepEqual(wrong, []);
});

test("so do the engine's messages", () => {
  const root = new URL("../", import.meta.url);
  const wrong = ["crates/", "src-tauri/src/"].flatMap((dir) => readdirSync(new URL(dir, root), { recursive: true })
    .map((f) => dir + f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".rs"))
    .flatMap((f) => readFileSync(new URL(f, root), "utf8").split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .flatMap((line) => [...line.matchAll(/Font [Ss]ettings › [^"\\]*/g)].map((m) => m[0]))))
    .filter((ref) => !PAGES.some((p) => ref.slice(ref.indexOf("›") + 2).startsWith(p)));
  assert.deepEqual(wrong, []);
});
