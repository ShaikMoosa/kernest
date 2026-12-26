// CJK and Design grids, CJK guides and the Instance Preview text (SMO-502).
import assert from "node:assert/strict";
import { xLineFor, gridLines, instancePreviewText } from "../src/lib/displayGrid.ts";

const { grid, guides } = gridLines({ cjkGrid: [2, 0], designGrid: [0, 4], cjkGuides: [10] }, 1000, 800, -200);
assert.deepEqual(grid, [[500, -200, 500, 800], [0, 50, 1000, 50], [0, 300, 1000, 300], [0, 550, 1000, 550]]);
assert.equal(guides.length, 4);
assert.deepEqual(guides[0], [100, -100, 900, -100]);
assert.deepEqual(gridLines({}, 1000, 800, -200), { grid: [], guides: [] });

assert.equal(instancePreviewText([{ name: "Instance Preview", value: "(\nA,\nb.alt\n)" }]), "/A/b.alt ");
assert.equal(instancePreviewText([{ name: "Instance Preview", value: "A", disabled: true }]), null);
assert.equal(instancePreviewText(undefined), null);

// The small cap or shoulder height stands in for the x-height.
assert.deepEqual(xLineFor(undefined, 500), { kind: "xHeight", y: 500 });
assert.deepEqual(xLineFor({ smallCapHeight: 560 }, 500), { kind: "smallCap", y: 560 });
assert.deepEqual(xLineFor({ shoulderHeight: 420 }, 500), { kind: "shoulder", y: 420 });

console.log("displayGrid tests passed");
