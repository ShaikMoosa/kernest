import test from "node:test";
import assert from "node:assert/strict";
import { fitStroke } from "../src/lib/pencil.ts";

const OPTS = { tolerance: 2, closeWithin: 12 };

// A deterministic wobble of up to ±0.4 units, like hand jitter after thinning.
const jitter = (i) => 0.4 * Math.sin(i * 12.9898) * Math.cos(i * 4.1414);

function circle(cx, cy, r, n = 240, turns = 1) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2 * turns;
    return { x: cx + r * Math.cos(a) + jitter(i), y: cy + r * Math.sin(a) + jitter(i + 7) };
  });
}

function polyline(corners, step = 2) {
  const out = [];
  for (let k = 0; k + 1 < corners.length; k++) {
    const [a, b] = [corners[k], corners[k + 1]];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let i = 0; i < n; i++) out.push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
  }
  out.push(corners[corners.length - 1]);
  return out;
}

/** Points along the path, densely, segment by segment. */
function flatten(path) {
  const n = path.nodes;
  const onIdx = n.flatMap((x, i) => (x.kind !== "offcurve" ? [i] : []));
  const pts = [];
  const count = path.closed ? onIdx.length : onIdx.length - 1;
  for (let k = 0; k < count; k++) {
    const i = onIdx[k], j = onIdx[(k + 1) % onIdx.length];
    const hs = [];
    for (let h = (i + 1) % n.length; h !== j; h = (h + 1) % n.length) hs.push(n[h]);
    const a = n[i], b = n[j];
    for (let s = 0; s <= 200; s++) {
      const t = s / 200, u = 1 - t;
      if (hs.length === 2) {
        pts.push({
          x: u * u * u * a.x + 3 * u * u * t * hs[0].x + 3 * u * t * t * hs[1].x + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * hs[0].y + 3 * u * t * t * hs[1].y + t * t * t * b.y,
        });
      } else {
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
  }
  return pts;
}

/** The largest distance from any sample to the drawn path. */
function deviation(samples, path) {
  const dense = flatten(path);
  let worst = 0;
  for (const p of samples) {
    let best = Infinity;
    for (let i = 1; i < dense.length; i++) {
      const a = dense[i - 1], b = dense[i];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

const onCurve = (path) => path.nodes.filter((n) => n.kind !== "offcurve");

test("a freehand circle released at its start closes with a few smooth nodes", () => {
  const samples = circle(300, 300, 200);
  const path = fitStroke(samples, OPTS);
  assert.ok(path);
  assert.equal(path.closed, true);
  const nodes = onCurve(path);
  assert.ok(nodes.length >= 2 && nodes.length <= 8, `${nodes.length} nodes`);
  assert.ok(nodes.every((n) => n.kind === "curve"));
  assert.ok(nodes.every((n) => n.smooth), "a round loop has no corners");
  assert.ok(deviation(samples, path) <= 2, `deviation ${deviation(samples, path)}`);
});

test("a loop released near (not on) its start still closes", () => {
  const samples = circle(0, 0, 150, 200).slice(0, 199); // stops ~9 units short
  const path = fitStroke(samples, OPTS);
  assert.equal(path?.closed, true);
});

test("an open S stroke stays open and fits within 2 units", () => {
  const samples = Array.from({ length: 301 }, (_, i) => {
    const x = i * 2;
    return { x, y: 120 * Math.sin((x / 600) * Math.PI * 2) + jitter(i) };
  });
  const path = fitStroke(samples, OPTS);
  assert.ok(path);
  assert.equal(path.closed, false);
  assert.ok(onCurve(path).length <= 8, `${onCurve(path).length} nodes`);
  const dev = deviation(samples, path);
  assert.ok(dev <= 2, `deviation ${dev}`);
  assert.deepEqual([path.nodes[0].x, path.nodes[0].y], [0, 0]);
});

test("a straight stroke becomes one line", () => {
  const samples = polyline([{ x: 10, y: 10 }, { x: 400, y: 210 }]).map((p, i) => ({ x: p.x + jitter(i) * 0.5, y: p.y + jitter(i + 3) * 0.5 }));
  const path = fitStroke(samples, OPTS);
  assert.ok(path);
  assert.deepEqual(path.nodes.map((n) => n.kind), ["line", "line"]);
});

test("a drawn rectangle keeps sharp corners", () => {
  const samples = polyline([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }, { x: 0, y: 0 }]);
  const path = fitStroke(samples, OPTS);
  assert.ok(path);
  assert.equal(path.closed, true);
  const nodes = onCurve(path);
  assert.equal(nodes.length, 4);
  assert.ok(nodes.every((n) => n.kind === "line" && !n.smooth));
  const pts = nodes.map((n) => `${n.x},${n.y}`).sort();
  assert.deepEqual(pts, ["0,0", "0,200", "300,0", "300,200"]);
});

test("an open stroke with a corner keeps the corner", () => {
  const samples = polyline([{ x: 0, y: 0 }, { x: 200, y: 200 }, { x: 400, y: 0 }]);
  const path = fitStroke(samples, OPTS);
  assert.ok(path);
  assert.equal(path.closed, false);
  const nodes = onCurve(path);
  assert.equal(nodes.length, 3);
  assert.deepEqual([nodes[1].x, nodes[1].y, nodes[1].smooth], [200, 200, false]);
});

test("very short strokes and single clicks draw nothing", () => {
  assert.equal(fitStroke([], OPTS), null);
  assert.equal(fitStroke([{ x: 5, y: 5 }], OPTS), null);
  assert.equal(fitStroke([{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }], OPTS), null);
});

test("dense high-DPI samples give the same shape as sparse ones", () => {
  const dense = fitStroke(circle(0, 0, 100, 2000), OPTS);
  const sparse = fitStroke(circle(0, 0, 100, 120), OPTS);
  assert.ok(dense && sparse);
  assert.ok(onCurve(dense).length <= 8 && onCurve(sparse).length <= 8);
  assert.ok(deviation(circle(0, 0, 100, 2000), dense) <= 2);
});

test("a closed path lists its closing handles last, like every other closed path", () => {
  const path = fitStroke(circle(0, 0, 100), OPTS);
  assert.ok(path);
  assert.notEqual(path.nodes[0].kind, "offcurve");
  assert.equal(path.nodes[path.nodes.length - 1].kind, "offcurve");
  assert.equal(path.nodes[0].kind, "curve");
});

test("a loop that stops well short of its start stays open", () => {
  const samples = circle(0, 0, 150, 200).slice(0, 190); // ~42 units short
  assert.equal(fitStroke(samples, OPTS)?.closed, false);
});

test("a jittery mouse loop (±1 screen pixel at 47%) still gives a few smooth nodes", () => {
  const s = 0.47, R = 90;
  const samples = [];
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    samples.push({ x: (R * Math.cos(a) + Math.sin(i * 7) * 0.8) / s, y: (R * Math.sin(a) + Math.cos(i * 5) * 0.8) / s });
  }
  const path = fitStroke(samples, { tolerance: 1.5 / s, closeWithin: 12 / s });
  assert.equal(path?.closed, true);
  assert.ok(onCurve(path).length <= 8, `${onCurve(path).length} nodes`);
});

test("a drawn circle gets nodes on its extremes, not two nodes with long handles", () => {
  // The stroke from testing 2.18.0 at 57% zoom: radius 70 screen pixels, started at
  // the right; before the fix it came out as two smooth nodes.
  const s = 0.57, R = 70 / s;
  const samples = Array.from({ length: 91 }, (_, i) => {
    const a = (i / 90) * Math.PI * 2;
    return { x: R * Math.cos(a), y: R * Math.sin(a) };
  });
  const path = fitStroke(samples, { tolerance: Math.max(1.5, 1.5 / s), closeWithin: 12 / s });
  assert.equal(path?.closed, true);
  const nodes = onCurve(path);
  assert.ok(nodes.length >= 4 && nodes.length <= 6, `${nodes.length} nodes`);
  // Every node sits at an extreme (top, bottom, left or right), within one sample's
  // spacing (here about 9 units), since nodes land on samples ...
  const step = (2 * Math.PI * R) / 90;
  for (const n of nodes) {
    const onX = Math.abs(Math.abs(n.x) - R) <= 3 && Math.abs(n.y) <= step;
    const onY = Math.abs(Math.abs(n.y) - R) <= 3 && Math.abs(n.x) <= step;
    assert.ok(onX || onY, `node ${n.x},${n.y} is not at an extreme`);
  }
  // ... with its handles lying flat, so it is the extreme of the drawn curve.
  path.nodes.forEach((n, i) => {
    if (n.kind === "offcurve") return;
    for (const j of [i - 1, i + 1]) {
      const h = path.nodes[(j + path.nodes.length) % path.nodes.length];
      if (h.kind !== "offcurve") continue;
      assert.ok(h.x === n.x || h.y === n.y, `handle ${h.x},${h.y} of ${n.x},${n.y} isn't level`);
    }
  });
  assert.ok(deviation(samples, path) <= Math.max(1.5, 1.5 / s), `deviation ${deviation(samples, path)}`);
});
