// The Heights and lines page: overshoot, stems measured from letters, line height.
import test from "node:test";
import assert from "node:assert/strict";
import { lineHeight, measuredStems, overshootOf, withOvershoot } from "../src/lib/heights.ts";

const metrics = { ascender: 800, capHeight: 700, xHeight: 500, descender: -200, italicAngle: 0 };
const shape = (points) => ({ closed: true, nodes: points.map(([x, y]) => ({ x, y, kind: "line", smooth: false })) });
// A 90-wide H with an 82 crossbar.
const H = shape([[0, 0], [90, 0], [90, 309], [410, 309], [410, 0], [500, 0], [500, 700], [410, 700], [410, 391], [90, 391], [90, 700], [0, 700]]);

test("overshoot makes the four zones, downwards at the baseline", () => {
  assert.deepEqual(withOvershoot([], metrics, 10), [
    { position: 0, size: -10 }, { position: 500, size: 10 }, { position: 700, size: 10 }, { position: 800, size: 10 },
  ]);
});

test("overshoot changes only the size of zones there, and keeps the others", () => {
  const zones = [{ position: -200, size: -12 }, { position: 500, size: 4 }, { position: 0, size: -4 }, { position: 700, size: 4 }, { position: 800, size: 4 }];
  assert.deepEqual(withOvershoot(zones, metrics, 16), [
    { position: -200, size: -12 }, { position: 500, size: 16 }, { position: 0, size: -16 }, { position: 700, size: 16 }, { position: 800, size: 16 },
  ]);
  assert.deepEqual(withOvershoot([{ position: 0, size: -10 }], metrics, 0).map((z) => z.size), [0, 0, 0, 0]);
  assert.equal(overshootOf(zones, metrics), 4);
  assert.equal(overshootOf([], metrics), 0);
});

test("stems are measured from H and n", () => {
  assert.deepEqual(measuredStems([H], [H]), { upright: 90, flat: 82 });
  assert.deepEqual(measuredStems([], []), { upright: null, flat: null });
});

test("line height follows what the export writes", () => {
  assert.equal(lineHeight(1000, metrics), 1.2);
  assert.equal(lineHeight(1000, { ...metrics, ascender: 900, descender: -400 }), 1.3);
  assert.equal(lineHeight(1000, metrics, { hheaAscender: 900, hheaDescender: -300, hheaLineGap: 100 }), 1.3);
});

test("stems are measured through shapes that overlap, as an H built of three bars", () => {
  const box = (x, y, w, h) => shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
  assert.deepEqual(measuredStems([box(80, 0, 90, 700), box(510, 0, 90, 700), box(80, 310, 520, 80)], []), { upright: 90, flat: 80 });
});
