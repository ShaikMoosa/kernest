import test from "node:test";
import assert from "node:assert/strict";
import { annotationExtent, annotationHandle, dragHandle, moveAnnotations, removeAnnotations, segmentDistance, wrapNote } from "../src/lib/annotations.ts";

const list = [{ kind: "plus", x: 0, y: 0 }, { kind: "circle", x: 10, y: 10, size: 40 }, { kind: "minus", x: 5, y: 5 }];

test("the picked annotations move and are removed together", () => {
  assert.deepEqual(moveAnnotations(list, [0, 2], 100, -10).map((a) => [a.x, a.y]), [[100, -10], [10, 10], [105, -5]]);
  assert.deepEqual(removeAnnotations(list, [0, 2]), [list[1]]);
});

test("a note wraps to its width and keeps its own line breaks", () => {
  assert.deepEqual(wrapNote("thicken the bowl\nhere", 16 + 7 * 7), ["thicken", "the", "bowl", "here"]);
  assert.deepEqual(wrapNote("abcdefgh", 16 + 7 * 3), ["abc", "def", "gh"]);
});

test("handles set the width, the diameter and the arrow's angle", () => {
  assert.equal(dragHandle({ kind: "text", x: 100, y: 0 }, { x: 420, y: 50 }).size, 320);
  assert.equal(dragHandle(list[1], { x: 10, y: -40 }).size, 100);
  // A tail dragged down and to the left leaves the arrow pointing up and right.
  assert.equal(dragHandle({ kind: "arrow", x: 0, y: 0 }, { x: -50, y: -50 }).angle, 45);
  assert.equal(annotationHandle(list[0], { x: 0, y: 0 }, 1, ""), null);
});

test("the distance to a shaft stops at its ends", () => {
  assert.equal(segmentDistance({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 3);
  assert.equal(segmentDistance({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
});

test("an annotation's extent takes in its whole shape", () => {
  assert.deepEqual(annotationExtent(list[1], { x: 100, y: 100 }, 1, ""), [{ x: 80, y: 80 }, { x: 120, y: 120 }]);
  assert.deepEqual(annotationExtent(list[0], { x: 1, y: 2 }, 1, ""), [{ x: 1, y: 2 }]);
});
