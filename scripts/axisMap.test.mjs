// Sliders hold user values and drawing takes design coordinates.
import assert from "node:assert/strict";
import { locationToDesign, locationToUser } from "../src/lib/axisMap.ts";

const weight = { name: "Weight", tag: "wght", min: 300, default: 300, max: 900, map: [[300, 60], [400, 90], [900, 220]] };
const width = { name: "Width", tag: "wdth", min: 75, default: 100, max: 100 };
const axes = [weight, width];

// Mapped and unmapped axes; an axis not set takes its default.
assert.deepEqual(locationToDesign(axes, { wght: 300 }), { wght: 60, wdth: 100 });
assert.deepEqual(locationToDesign(axes, { wght: 350, wdth: 80 }), { wght: 75, wdth: 80 });
// An instance's design location back on the sliders, keeping axes it doesn't name.
assert.deepEqual(locationToUser(axes, { wght: 90 }), { wght: 400 });
assert.deepEqual(locationToUser(axes, { wght: 220, wdth: 75 }), { wght: 900, wdth: 75 });

console.log("axisMap tests passed");
