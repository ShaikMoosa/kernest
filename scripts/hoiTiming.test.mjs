import assert from "node:assert/strict";
import { test } from "node:test";
import { timing } from "../src/lib/hoiTiming.ts";

test("even speed is the diagonal, and a node that stays put too", () => {
  assert.deepEqual(timing((t) => [t * 100, 0], 4), [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(timing(() => [5, 5], 2), [0, 0.5, 1]);
});

test("easing in is flat first, steep later", () => {
  const out = timing((t) => [t * t * 100, 0], 4);
  assert.deepEqual(out, [0, 0.0625, 0.25, 0.5625, 1]);
});

test("going past the end and back still only moves forward", () => {
  const out = timing((t) => [Math.sin(t * Math.PI) * 10, 0], 8);
  assert.ok(out.every((v, i) => i === 0 || v >= out[i - 1]));
  assert.equal(out.at(-1), 1);
});
