import { test } from "node:test";
import assert from "node:assert/strict";
import { startLanguage } from "../src/lib/startLanguage.ts";

test("a saved choice wins over the system language", () => {
  for (const saved of ["en", "es", "ar", "zh"]) assert.equal(startLanguage(saved, "fr-FR"), saved);
  assert.equal(startLanguage("en", "zh-CN"), "en");
});

test("Simplified Chinese systems start in Chinese", () => {
  for (const system of ["zh", "zh-CN", "zh-SG", "zh-MY", "zh-Hans", "zh-Hans-HK"]) {
    assert.equal(startLanguage(null, system), "zh", system);
  }
});

test("Traditional Chinese systems start in English", () => {
  for (const system of ["zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-MY"]) {
    assert.equal(startLanguage(null, system), "en", system);
  }
});

test("Spanish and Arabic go by the language alone, anything else is English", () => {
  assert.equal(startLanguage(null, "es-MX"), "es");
  assert.equal(startLanguage(null, "ar-EG"), "ar");
  assert.equal(startLanguage(null, "fr-FR"), "en");
  assert.equal(startLanguage("de", "es-ES"), "es");
});
