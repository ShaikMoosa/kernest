// The lessons name menus and buttons; a rename must not leave them behind (SMO-541).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("every name a lesson uses is on screen", () => {
  const lessons = read("src/lib/lessons.ts");
  const app = [read("src/menus.ts"), read("src/lib/settingsPages.ts"),
    ...readdirSync(new URL("../src/components", import.meta.url), { recursive: true }).filter((f) => f.endsWith(".tsx")).map((f) => read(`src/components/${f.replaceAll("\\", "/")}`))].join("\n");
  for (const name of ["Show Alignment Zones", "Masters and axes", "Add Extremes", "Harmonize", "Guide", "Suggested spacing",
    "Groups", "Pairs to check", "Next pair", "Colour palettes", "Add palette", "Copy colours to…"]) {
    assert.ok(lessons.includes(name), `no lesson mentions ${name}`);
    assert.ok(app.includes(`t("${name}")`), `nothing on screen is called ${name}`);
  }
});
