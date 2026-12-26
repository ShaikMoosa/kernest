// Edit View tools (SMO-76): Handbook 3.1.1, 3.2.1, 3.2.3, 3.2.4, 3.2.17, 3.8.2 and 3.11.1.
import test from "node:test";
import assert from "node:assert/strict";
import {
  allNodeKeys, clickNode, invertNodeSelection, keepSelectionOnSwitch, levelHandles, nudgeStep, panTo, pathNodeKeys, penDown, penDrag, toggleSmooth, wheelPan,
} from "../src/lib/editTools.ts";
import { moveSelection, pathsToSvg } from "../src/lib/outline.ts";

const on = (x, y, kind = "line", smooth = false) => ({ x, y, kind, smooth });
const off = (x, y) => ({ x, y, kind: "offcurve", smooth: false });
const list = (s) => [...s].sort();
const never = () => false;

test("3.1.1 Draw: clicks add corner points and clicking the first point closes the path", () => {
  const paths = [];
  let pen = { path: null, pendingOut: null };
  for (const p of [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]) {
    const r = penDown(paths, pen, p, never);
    pen = r.pen;
    assert.equal(r.closed, false);
  }
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0].nodes.map((n) => [n.x, n.y, n.kind]), [[0, 0, "line"], [100, 0, "line"], [100, 100, "line"]]);
  // Clicking near the first point closes the path; the pen is free again.
  const r = penDown(paths, pen, { x: 1, y: 1 }, (first) => first.x === 0 && first.y === 0);
  assert.equal(r.closed, true);
  assert.equal(paths[0].closed, true);
  assert.equal(paths[0].nodes.length, 3, "no extra point at the click");
  assert.deepEqual(r.pen, { path: null, pendingOut: null });
  assert.equal(pathsToSvg(paths), "M0 0L100 0L100 100L0 0Z");
  // The next click starts a new path.
  penDown(paths, r.pen, { x: 300, y: 0 }, never);
  assert.equal(paths.length, 2);
});

test("3.1.1 Draw: a single point can't be closed onto itself", () => {
  const paths = [];
  const first = penDown(paths, { path: null, pendingOut: null }, { x: 0, y: 0 }, () => true);
  const r = penDown(paths, first.pen, { x: 0, y: 0 }, () => true);
  assert.equal(r.closed, false);
  assert.equal(paths[0].nodes.length, 2);
});

test("3.1.1 Draw: dragging makes a smooth curve point with mirrored handles", () => {
  const paths = [];
  let r = penDown(paths, { path: null, pendingOut: null }, { x: 0, y: 0 }, never);
  r = penDown(paths, r.pen, { x: 200, y: 0 }, never);
  // Drag from (200,0) to (200,80): the point gets an incoming handle at (200,-80).
  const d = penDrag(paths, r.drag.pi, r.drag.ni, { x: 200, y: 0 }, { x: 200.4, y: 79.6 });
  assert.deepEqual(d.pendingOut, { x: 200, y: 80 });
  const nodes = d.paths[0].nodes;
  assert.deepEqual(nodes.map((n) => [n.x, n.y, n.kind]), [[0, 0, "line"], [0, 0, "offcurve"], [200, -80, "offcurve"], [200, 0, "curve"]]);
  assert.equal(nodes[3].smooth, true);
  assert.equal(paths[0].nodes.length, 2, "the drag works on a copy");
  // The next click uses the outgoing handle: a curve segment to the new point.
  const next = penDown(d.paths, { path: 0, pendingOut: d.pendingOut }, { x: 400, y: 0 }, never);
  assert.deepEqual(next.paths[0].nodes.slice(4).map((n) => [n.x, n.y, n.kind]), [[200, 80, "offcurve"], [400, 0, "offcurve"], [400, 0, "curve"]]);
  // Dragging again from a point that's already a curve point only moves its handle.
  const again = penDrag(next.paths, 0, 6, { x: 400, y: 0 }, { x: 400, y: 50 });
  assert.equal(again.paths[0].nodes.length, 7);
  assert.deepEqual([again.paths[0].nodes[5].x, again.paths[0].nodes[5].y], [400, -50]);
});

test("3.1.1 Draw: closing after a drag makes the closing segment a curve", () => {
  const paths = [];
  let r = penDown(paths, { path: null, pendingOut: null }, { x: 0, y: 0 }, never);
  r = penDown(paths, r.pen, { x: 100, y: 0 }, never);
  r = penDown(paths, r.pen, { x: 100, y: 100 }, never);
  const d = penDrag(paths, 0, r.drag.ni, { x: 100, y: 100 }, { x: 60, y: 140 });
  const c = penDown(d.paths, { path: 0, pendingOut: d.pendingOut }, { x: 0, y: 0 }, () => true);
  assert.equal(c.closed, true);
  assert.equal(c.paths[0].nodes[0].kind, "curve");
  assert.deepEqual(c.paths[0].nodes.slice(-2).map((n) => [n.x, n.y]), [[60, 140], [0, 0]]);
});

const square = { closed: true, nodes: [on(0, 0), on(100, 0), on(100, 100), on(0, 100)] };
const locked = { closed: true, locked: true, nodes: [on(200, 0), on(300, 0), on(300, 100)] };

test("3.2.1 Selecting: click, Shift+click, double-click, Select All and Invert", () => {
  let r = clickNode(new Set(["0:0", "0:1"]), "0:2", false);
  assert.deepEqual([list(r.selection), r.fresh], [["0:2"], true]);
  // Clicking a selected node keeps the selection, so dragging moves all of it.
  r = clickNode(new Set(["0:0", "0:1"]), "0:1", false);
  assert.deepEqual([list(r.selection), r.fresh], [["0:0", "0:1"], false]);
  // Shift adds a node or takes it out.
  assert.deepEqual(list(clickNode(new Set(["0:0"]), "0:3", true).selection), ["0:0", "0:3"]);
  assert.deepEqual(list(clickNode(new Set(["0:0", "0:3"]), "0:3", true).selection), ["0:0"]);
  // Double-clicking a node selects its whole path.
  assert.deepEqual(list(pathNodeKeys([square, locked], 0)), ["0:0", "0:1", "0:2", "0:3"]);
  assert.equal(pathNodeKeys([square], 5).size, 0);
});

test("3.2.17 Locking: locked paths stay out of Select All and Invert Selection", () => {
  const paths = [square, locked];
  assert.deepEqual(list(allNodeKeys(paths)), ["0:0", "0:1", "0:2", "0:3"]);
  assert.deepEqual(list(invertNodeSelection(paths, new Set(["0:0", "0:2"]))), ["0:1", "0:3"]);
  // Enter leaves a locked path's nodes alone even if they were selected somehow.
  const curvy = { closed: true, locked: true, nodes: [on(0, 0, "curve", true), off(10, 0), off(20, 0)] };
  assert.equal(toggleSmooth([curvy], new Set(["0:0"])), null);
});

test("3.2.3 Moving: arrow keys move by 1, Shift by 10, Ctrl by 100", () => {
  assert.deepEqual(nudgeStep("ArrowLeft", { shift: false, ctrl: false }), [-1, 0]);
  assert.deepEqual(nudgeStep("ArrowUp", { shift: true, ctrl: false }), [0, 10]);
  assert.deepEqual(nudgeStep("ArrowDown", { shift: false, ctrl: true }), [0, -100]);
  assert.deepEqual(nudgeStep("ArrowRight", { shift: true, ctrl: true }), [100, 0]);
  assert.equal(nudgeStep("a", { shift: false, ctrl: false }), null);
  // The font's own increments (SMO-68).
  const steps = { small: 2, big: 25, huge: 250 };
  assert.deepEqual(nudgeStep("ArrowRight", { shift: false, ctrl: false }, steps), [2, 0]);
  assert.deepEqual(nudgeStep("ArrowUp", { shift: true, ctrl: false }, steps), [0, 25]);
  assert.deepEqual(nudgeStep("ArrowLeft", { shift: false, ctrl: true }, steps), [-250, 0]);
});

test("3.2.3 Moving: a node takes its handles along; a handle moves alone", () => {
  const curve = { closed: false, nodes: [on(0, 0), off(30, 50), off(70, 50), on(100, 0, "curve")] };
  const moved = moveSelection([curve], new Set(["0:3"]), 10, -5);
  assert.deepEqual(moved[0].nodes.map((n) => [n.x, n.y]), [[0, 0], [30, 50], [80, 45], [110, -5]]);
  const handle = moveSelection([curve], new Set(["0:1"]), 0, 20);
  assert.deepEqual(handle[0].nodes.map((n) => [n.x, n.y]), [[0, 0], [30, 70], [70, 50], [100, 0]]);
  assert.deepEqual(curve.nodes[3], on(100, 0, "curve"), "the original is untouched");
});

test("3.2.4 Converting: Enter switches selected points between smooth and corner", () => {
  const p = { closed: true, nodes: [on(0, 0, "curve", false), off(10, 20), off(30, 20), { ...on(40, 0, "curve", true), g2: true }, off(50, -20), off(-10, -20)] };
  const next = toggleSmooth([p], new Set(["0:0", "0:3", "0:1"]));
  assert.equal(next[0].nodes[0].smooth, true);
  assert.equal(next[0].nodes[3].smooth, false);
  assert.equal(next[0].nodes[3].g2, false, "a corner is never super-smooth");
  assert.equal(next[0].nodes[1].smooth, false, "handles are skipped");
  assert.equal(p.nodes[0].smooth, false, "the original is untouched");
  assert.equal(toggleSmooth([p], new Set(["0:1"])), null, "only handles: nothing to do");
});

test("3.8.2 Panning: the Hand tool follows the pointer; the wheel scrolls", () => {
  const view = { s: 0.5, ox: 100, oy: 400 };
  assert.deepEqual(panTo(view, { x: 10, y: 10 }, { x: 60, y: -20 }), { s: 0.5, ox: 150, oy: 370 });
  // Scrolling down moves the drawing up; Shift scrolls sideways; a trackpad does both.
  assert.deepEqual(wheelPan(view, { deltaX: 0, deltaY: 30, shiftKey: false }), { s: 0.5, ox: 100, oy: 370 });
  assert.deepEqual(wheelPan(view, { deltaX: 0, deltaY: 30, shiftKey: true }), { s: 0.5, ox: 70, oy: 400 });
  assert.deepEqual(wheelPan(view, { deltaX: -12, deltaY: 8, shiftKey: false }), { s: 0.5, ox: 112, oy: 392 });
});

test("3.11.1 Info box: typing a node's X or Y moves it there with its handles", () => {
  // The info box's X and Y fields call moveSelection with the difference.
  const curve = { closed: false, nodes: [on(0, 0), off(30, 50), off(70, 50), on(100, 0, "curve")] };
  const node = curve.nodes[3];
  const typedX = 140;
  const moved = moveSelection([curve], new Set(["0:3"]), typedX - node.x, 0);
  assert.deepEqual([moved[0].nodes[3].x, moved[0].nodes[2].x], [140, 110]);
});

test("10.8.2 Keep Layer Selection in Sync: only on, and only between matching layers", () => {
  const a = [square, locked];
  const same = [{ ...square, nodes: square.nodes.map((n) => ({ ...n, x: n.x + 30 })) }, locked];
  assert.equal(keepSelectionOnSwitch(a, same, true), true);
  assert.equal(keepSelectionOnSwitch(a, same, false), false, "switched off");
  assert.equal(keepSelectionOnSwitch(a, [square], true), false, "a path missing");
  const extra = [{ ...square, nodes: [...square.nodes, on(50, 120)] }, locked];
  assert.equal(keepSelectionOnSwitch(a, extra, true), false, "a point more");
});

// SMO-91 · Glyphs' modifier gestures (Handbook 3.1.1, 3.2.1, 3.2.3, 3.2.4).
import { hitSegment, lineToCurve, movePointsOnly, penInHandle, segmentKeys, segmentsOf, stepPoint } from "../src/lib/editTools.ts";

const sq = { closed: true, nodes: [on(0, 0), on(100, 0), on(100, 100), on(0, 100)] };
const bowl = { closed: false, nodes: [on(0, 0), off(0, 55), off(45, 100), on(100, 100, "curve"), on(200, 100)] };

test("Tab and Shift+Tab step along the path", () => {
  assert.deepEqual(list(stepPoint([sq], new Set(["0:1"]), 1)), ["0:2"]);
  assert.deepEqual(list(stepPoint([sq], new Set(["0:3"]), 1)), ["0:0"], "a closed path wraps");
  assert.deepEqual(list(stepPoint([sq], new Set(["0:0"]), -1)), ["0:3"]);
  // On an open path the handles are skipped and the ends stop.
  assert.deepEqual(list(stepPoint([bowl], new Set(["0:0"]), 1)), ["0:3"]);
  assert.deepEqual(list(stepPoint([bowl], new Set(["0:4"]), 1)), ["0:4"]);
  assert.equal(stepPoint([sq], new Set(["0:0", "0:1"]), 1), null, "only with one point selected");
});

test("segments run from node to node, the closing one included", () => {
  assert.deepEqual(segmentsOf(sq, 0).map((s) => [s.start, s.end]), [[0, 1], [1, 2], [2, 3], [3, 0]]);
  assert.deepEqual(segmentsOf(bowl, 0).map((s) => [s.start, s.end, s.offs]), [[0, 3, [1, 2]], [3, 4, []]]);
});

test("clicking a segment finds it, and selects its two nodes", () => {
  const seg = hitSegment([sq], { x: 50, y: 2 }, 4);
  assert.deepEqual([seg.start, seg.end], [0, 1]);
  assert.deepEqual(list(segmentKeys(seg)), ["0:0", "0:1"]);
  assert.equal(hitSegment([sq], { x: 50, y: 50 }, 4), null, "inside the shape is not on a segment");
  const curve = hitSegment([bowl], { x: 29, y: 71 }, 4);
  assert.deepEqual([curve?.start, curve?.end], [0, 3], "curves are hit along their length");
  assert.equal(hitSegment([{ ...sq, locked: true }], { x: 50, y: 2 }, 4), null, "locked paths are left alone");
});

test("Alt+click turns a line into a curve with handles at thirds", () => {
  const [p] = lineToCurve([sq], { pi: 0, start: 0, end: 1, offs: [] });
  assert.deepEqual(p.nodes.slice(0, 4).map((n) => [n.x, n.y, n.kind]), [[0, 0, "line"], [33, 0, "offcurve"], [67, 0, "offcurve"], [100, 0, "curve"]]);
  // The closing segment gets its handles after the last node.
  const [q] = lineToCurve([sq], { pi: 0, start: 3, end: 0, offs: [] });
  assert.deepEqual(q.nodes.slice(4).map((n) => [n.x, n.y]), [[0, 67], [0, 33]]);
  assert.equal(q.nodes[0].kind, "curve");
  assert.equal(lineToCurve([bowl], segmentsOf(bowl, 0)[0]), null, "a curve stays as it is");
});

test("Alt-moves leave the handles where they are", () => {
  const [p] = movePointsOnly([bowl], new Set(["0:3"]), 10, 0);
  assert.deepEqual([p.nodes[2].x, p.nodes[3].x], [45, 110]);
  const [q] = moveSelection([bowl], new Set(["0:3"]), 10, 0);
  assert.equal(q.nodes[2].x, 55, "a plain move takes the handle along");
});

test("drawing with Alt keeps the incoming handle; Ctrl keeps it on one line", () => {
  const origin = { x: 100, y: 0 };
  assert.deepEqual(penInHandle("alt", origin, { x: 60, y: 0 }, { x: 100, y: 80 }), { x: 60, y: 0 });
  // Ctrl: 40 long, opposite the outgoing handle (straight up), so straight down.
  assert.deepEqual(penInHandle("ctrl", origin, { x: 60, y: 0 }, { x: 100, y: 80 }), { x: 100, y: -40 });
  const paths = [{ closed: false, nodes: [on(0, 0), on(100, 0)] }];
  const d = penDrag(paths, 0, 1, origin, { x: 100, y: 80 }, { x: 60, y: 0 }, false);
  assert.deepEqual(d.inHandle, { x: 60, y: 0 });
  assert.deepEqual(d.pendingOut, { x: 100, y: 80 });
  assert.equal(d.paths[0].nodes.at(-1).smooth, false, "Alt makes a corner");
});

// SMO-49 · The Zoom tool (Handbook 3.8.1).
import { zoomView, zoomToRect, MAX_SCALE, MIN_SCALE } from "../src/lib/editTools.ts";

test("a click zooms in 2x around the click point; Alt+click halves", () => {
  const v = { s: 1, ox: 100, oy: 500 };
  const inV = zoomView(v, 2, { x: 300, y: 200 });
  assert.equal(inV.s, 2);
  // The font point under the click stays under the click.
  const font = { x: (300 - v.ox) / v.s, y: (v.oy - 200) / v.s };
  assert.deepEqual([inV.ox + font.x * inV.s, inV.oy - font.y * inV.s], [300, 200]);
  assert.equal(zoomView(v, 0.5, { x: 300, y: 200 }).s, 0.5);
  assert.equal(zoomView({ s: 30, ox: 0, oy: 0 }, 2, { x: 0, y: 0 }).s, MAX_SCALE, "clamped at the top");
  assert.equal(zoomView({ s: 0.03, ox: 0, oy: 0 }, 0.5, { x: 0, y: 0 }).s, MIN_SCALE, "and at the bottom");
});

test("dragging a rectangle fits it to the view", () => {
  const v = { s: 0.5, ox: 0, oy: 600 };
  // A 100 x 50 screen rectangle (200 x 100 font units) on an 800 x 600 canvas.
  const z = zoomToRect(v, { x: 100, y: 300 }, { x: 200, y: 350 }, 800, 600);
  assert.equal(z.s, 4, "the wider side fills the width: 0.5 x 800/100");
  // Its centre (300, 550 in font units) lands in the middle of the canvas.
  assert.deepEqual([z.ox + 300 * z.s, z.oy - 550 * z.s], [400, 300]);
  assert.equal(zoomToRect(v, { x: 10, y: 10 }, { x: 12, y: 40 }, 800, 600), null, "a tiny drag is a click");
});

// SMO-46 · Inflection markers (Handbook 3.2.15).
import { inflectionPoints } from "../src/lib/editTools.ts";

test("an S-curve shows one inflection; bulges and lines none", () => {
  const s = { closed: false, nodes: [on(0, 0), off(100, 50), off(0, 150), on(100, 200, "curve")] };
  assert.deepEqual(inflectionPoints([s]), [{ x: 50, y: 100 }]);
  const bulge = { closed: false, nodes: [on(0, 0), off(0, 200), off(200, 200), on(200, 0, "curve")] };
  assert.deepEqual(inflectionPoints([bulge, sq]), []);
});

test("level handles keeps a smooth node's handle in line with the straight segment beside it", () => {
  const path = { closed: false, nodes: [on(0, 0), on(100, 100, "line", true), off(130, 130), off(170, 130), on(200, 100, "curve")] };
  assert.equal(levelHandles([path], new Set(["0:1"])), null);
});

test("level handles turns a smooth node's two handles onto one axis", () => {
  const n = (x, y, kind = "offcurve", smooth = false) => ({ x, y, kind, smooth });
  const path = { closed: false, nodes: [n(0, 0, "line"), n(0, 50), n(60, 108), n(100, 100, "curve", true), n(130, 94), n(200, 40), n(200, 0, "curve")] };
  const [out] = levelHandles([path], new Set(["0:3"]));
  assert.deepEqual([out.nodes[2].y, out.nodes[4].y], [100, 100]);
  assert.deepEqual([out.nodes[2].x, out.nodes[4].x], [59, 131], "lengths kept");
  assert.equal(levelHandles([out], new Set(["0:3"])), null, "already level");
  assert.equal(levelHandles([path], new Set(["0:0"])), null, "no handles");
});
