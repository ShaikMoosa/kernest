import { test } from "node:test";
import assert from "node:assert/strict";
import { corners, cropTo, resize, rotate, shownPart, toCanvas, toImage, transformImage } from "../src/lib/imageTransform.ts";

const image = { path: "a.png", x: 10, y: 20, scaleX: 2, scaleY: 2, angle: 0 };
const all = [0, 0, 100, 50];
const near = (p, x, y) => assert.ok(Math.hypot(p.x - x, p.y - y) < 1e-6, `${JSON.stringify(p)} is not ${x}, ${y}`);

test("image points and canvas points convert both ways", () => {
  const turned = { ...image, angle: 90 };
  near(toCanvas(turned, { x: 5, y: 0 }), 10, 30);
  near(toImage(turned, { x: 10, y: 30 }), 5, 0);
});

test("resizing keeps the opposite corner and the proportions", () => {
  const out = resize(image, all, 2, { x: 410, y: 220 }, false);
  assert.equal(out.scaleX, 4);
  assert.equal(out.scaleY, 4);
  near(corners(out, all)[0], 10, 20);
  const free = resize(image, all, 2, { x: 410, y: 120 }, true);
  assert.deepEqual([free.scaleX, free.scaleY], [4, 2]);
  // Dragging the bottom left keeps the top right.
  near(corners(resize(image, all, 0, { x: 110, y: 70 }, false), all)[2], 210, 120);
});

test("an image can't be resized away or flipped", () => {
  assert.equal(resize(image, all, 2, { x: 10, y: 20 }, false), image);
  assert.equal(resize(image, all, 2, { x: -300, y: 300 }, true), image);
});

test("rotating turns about the middle and can snap", () => {
  // The middle is (110, 70).
  const out = rotate(image, all, { x: 210, y: 70 }, { x: 110, y: 170 }, false);
  assert.equal(out.angle, 90);
  near(toCanvas(out, { x: 50, y: 25 }), 110, 70);
  assert.equal(rotate(image, all, { x: 210, y: 70 }, { x: 210, y: 90 }, true).angle, 15);
});

test("cropping moves one corner and stays inside the picture", () => {
  assert.deepEqual(cropTo(image, 100, 50, 2, { x: 110, y: 70 }).crop, [0, 0, 50, 25]);
  assert.deepEqual(cropTo(image, 100, 50, 0, { x: 30, y: 40 }).crop, [10, 10, 90, 40]);
  assert.deepEqual(cropTo(image, 100, 50, 2, { x: 9999, y: 9999 }).crop, [0, 0, 100, 50]);
  assert.deepEqual(cropTo(image, 100, 50, 2, { x: -50, y: -50 }).crop, [0, 0, 1, 1]);
  assert.deepEqual(shownPart(image, 100, 50), all);
});

test("transforms scale, turn and mirror an image", () => {
  const origin = { x: 10, y: 20 };
  const bigger = transformImage(image, [2, 0, 0, 2, 0, 0], origin);
  assert.deepEqual([bigger.x, bigger.y, bigger.scaleX, bigger.scaleY, bigger.angle], [10, 20, 4, 4, 0]);
  assert.equal(transformImage(image, [0, 1, -1, 0, 0, 0], origin).angle, 90);
  const mirrored = transformImage(image, [-1, 0, 0, 1, 0, 0], { x: 110, y: 0 });
  near(toCanvas(mirrored, { x: 100, y: 50 }), 10, 120);
  near(toCanvas(mirrored, { x: 0, y: 0 }), 210, 20);
});
