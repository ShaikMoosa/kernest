import { test } from "node:test";
import assert from "node:assert/strict";
import { countSteps, drawnSteps } from "../src/lib/steps.ts";

const g = (name, drawn) => ({ name, lsb: drawn ? 40 : null });

test("n and o, then h, m, u and r, count as drawn only once all are there", () => {
  assert.deepEqual(drawnSteps([g("n", true), g("o", false)]), { drawn: false, built: false });
  assert.deepEqual(drawnSteps([g("n", true), g("o", true), g("h", true), g("m", false)]), { drawn: true, built: false });
  assert.deepEqual(drawnSteps([..."nohmur"].map((c) => g(c, true))), { drawn: true, built: true });
});

test("a font without those letters counts any drawing", () => {
  assert.deepEqual(drawnSteps([g("alef", true)]), { drawn: true, built: true });
  assert.deepEqual(drawnSteps([g("alef", false)]), { drawn: false, built: false });
});

test("an old kerned step is not counted", () => {
  assert.equal(countSteps(["created", "kerned"]), 1);
});
