/**
 * SMO-47 (Handbook 3.1.2): the Pencil tool turns a freehand stroke into a Bézier
 * path. Samples are thinned, split at sharp corners, and each stretch between
 * corners becomes one line (when it is straight) or a run of smooth cubics, fitted
 * by Schneider's method and split where the fit strays past the tolerance.
 * Type-only imports besides fitCurve, so the Node test runner can load it.
 */
import type { EditNode, EditPath } from "./outline";
import { fitPoints, len, sub, unit, type Cubic, type P } from "./fitCurve.ts";

export interface PencilOptions {
  /** Largest distance, in font units, from a sample to the fitted path. */
  tolerance: number;
  /** A stroke that ends this close to where it started (font units) closes. */
  closeWithin: number;
}

/** A turn sharper than this (in degrees) over the corner window is a corner. */
const CORNER_DEGREES = 60;

/**
 * A stretch that turns further than this (in degrees) is split even when one cubic
 * would fit it, so a drawn circle gets a node at each extreme instead of two nodes
 * with very long handles (SMO-47 follow-up). Splits land on the nearest extreme.
 */
const MAX_TURN_DEGREES = 100;

type Piece = { line: true; a: P; b: P } | { line: false; cubic: Cubic };
/** Pieces from one corner (or the start) to the next, joined smoothly inside. */
type Run = Piece[];

/**
 * The fitted path for a stroke of samples in font units, or `null` when the stroke
 * is too short to draw anything.
 */
export function fitStroke(samples: P[], opts: PencilOptions): EditPath | null {
  const tol = Math.max(0.25, opts.tolerance);
  // Rounding the result to whole units moves points by up to √½ unit; fit tighter
  // so the rounded path still keeps within the tolerance.
  const fitTol = Math.max(0.25, tol - 0.75);
  const pts = thin(samples, Math.min(tol / 2, 1));
  if (pts.length < 2) return null;
  const total = pathLength(pts);
  if (total < Math.max(3 * tol, 4)) return null;

  const closed = pts.length >= 4 && len(sub(pts[pts.length - 1], pts[0])) <= opts.closeWithin && total > 4 * opts.closeWithin;
  const reach = Math.max(4 * tol, total / 40);

  if (!closed) {
    const corners = findCorners(pts, reach, false);
    const cuts = [0, ...corners, pts.length - 1];
    const runs: Run[] = [];
    for (let k = 0; k + 1 < cuts.length; k++) runs.push(fitRun(smooth(pts.slice(cuts[k], cuts[k + 1] + 1), false), null, null, reach, fitTol));
    return toPath(runs, false);
  }

  // Closed: a ring of samples without the ending that doubles back onto the start.
  let ring = pts.slice();
  while (ring.length > 3 && len(sub(ring[ring.length - 1], ring[0])) < opts.closeWithin / 2) ring.pop();
  if (ring.length < 3) return null;
  const corners = findCorners(ring, reach, true);
  if (corners.length === 0) {
    // One smooth loop: start anywhere, with the tangent through the start point.
    const even = smooth(ring, true);
    // Level at the start too when it is nearly so (a loop begun at an extreme).
    const through = tangentThrough(even, 0, reach, true);
    const tStart = through && snapToAxis(through);
    const loop = [...even, even[0]];
    const run = fitRun(loop, tStart, tStart ? { x: -tStart.x, y: -tStart.y } : null, reach, fitTol);
    return toPath([run], true, true);
  }
  // Start at the first corner and fit from corner to corner around the ring.
  const shift = corners[0];
  ring = [...ring.slice(shift), ...ring.slice(0, shift)];
  const cuts = corners.map((c) => (c - shift + ring.length) % ring.length).sort((a, b) => a - b);
  cuts.push(ring.length);
  const loop = [...ring, ring[0]];
  const runs: Run[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) runs.push(fitRun(smooth(loop.slice(cuts[k], cuts[k + 1] + 1), false), null, null, reach, fitTol));
  return toPath(runs, true, false);
}

// ---------- Samples ----------

/** Drops samples closer than `gap` to the last one kept; the last sample stays. */
function thin(samples: P[], gap: number): P[] {
  const out: P[] = [];
  for (const p of samples) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (out.length === 0 || len(sub(p, out[out.length - 1])) >= gap) out.push({ x: p.x, y: p.y });
  }
  const last = samples[samples.length - 1];
  if (out.length > 1 && last && len(sub(last, out[out.length - 1])) > 0) out[out.length - 1] = { x: last.x, y: last.y };
  return out;
}

/**
 * Evens out hand and pixel jitter with a few passes of a [1 2 1] average. The ends
 * of an open run (its corners) stay put; a ring is averaged all the way round.
 */
function smooth(pts: P[], ring: boolean, passes = 3): P[] {
  const n = pts.length;
  if (n < 3) return pts;
  let cur = pts;
  for (let pass = 0; pass < passes; pass++) {
    cur = cur.map((p, i) => {
      if (!ring && (i === 0 || i === n - 1)) return p;
      const a = cur[(i - 1 + n) % n], b = cur[(i + 1) % n];
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return cur;
}

function pathLength(pts: P[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += len(sub(pts[i], pts[i - 1]));
  return d;
}

/** The index `reach` along the stroke from `i` (forwards with step 1, back with -1). */
function walk(pts: P[], i: number, step: 1 | -1, reach: number, ring: boolean): number {
  const n = pts.length;
  let j = i, d = 0;
  for (let k = 0; k < n - 1; k++) {
    const next = ring ? (j + step + n) % n : j + step;
    if (next < 0 || next >= n) break;
    d += len(sub(pts[next], pts[j]));
    j = next;
    if (d >= reach) break;
  }
  return j;
}

/** The direction through point `i`, from the samples `reach` behind to those ahead. */
function tangentThrough(pts: P[], i: number, reach: number, ring: boolean): P | null {
  return unit(sub(pts[walk(pts, i, 1, reach, ring)], pts[walk(pts, i, -1, reach, ring)]));
}

/** How far the stroke turns at `i`, in degrees, over `reach` either side. */
function turnAt(pts: P[], i: number, reach: number, ring: boolean): number {
  const back = walk(pts, i, -1, reach, ring), ahead = walk(pts, i, 1, reach, ring);
  if (back === i || ahead === i) return 0;
  const din = unit(sub(pts[i], pts[back])), dout = unit(sub(pts[ahead], pts[i]));
  if (!din || !dout) return 0;
  const dot = Math.max(-1, Math.min(1, din.x * dout.x + din.y * dout.y));
  return (Math.acos(dot) * 180) / Math.PI;
}

/**
 * Sharp corners: the sample where the turn peaks within each stretch turning by more
 * than CORNER_DEGREES. Never the ends of an open stroke.
 */
function findCorners(pts: P[], reach: number, ring: boolean): number[] {
  const n = pts.length;
  const turns = pts.map((_, i) => (!ring && (i === 0 || i === n - 1) ? 0 : turnAt(pts, i, reach, ring)));
  const corners: number[] = [];
  let i = 0;
  // On a ring, start scanning where the stroke is not turning, so no stretch wraps.
  let start = 0;
  if (ring) {
    const calm = turns.findIndex((t) => t <= CORNER_DEGREES);
    if (calm < 0) return [];
    start = calm;
  }
  while (i < n) {
    const k = (start + i) % n;
    if (turns[k] > CORNER_DEGREES) {
      let best = k;
      while (i < n && turns[(start + i) % n] > CORNER_DEGREES) {
        const m = (start + i) % n;
        if (turns[m] > turns[best]) best = m;
        i++;
      }
      corners.push(best);
    } else {
      i++;
    }
  }
  return corners.sort((a, b) => a - b);
}

// ---------- Fitting ----------

/** The largest distance from a sample to the straight line from first to last. */
function offLine(pts: P[]): number {
  const a = pts[0], b = pts[pts.length - 1];
  const d = sub(b, a), l = len(d);
  // A loop, not Math.max(...): long strokes can pass the argument limit.
  let most = 0;
  for (const p of pts) most = Math.max(most, l < 1e-9 ? len(sub(p, a)) : Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / l);
  return most;
}

/**
 * The pieces for the samples between two corners (or around a whole smooth loop):
 * a line when they are straight, otherwise cubics split where the fit strays.
 * `t1`/`t2` override the end tangents (a smooth loop's start, where they look
 * across the seam).
 */
function fitRun(pts: P[], t1: P | null, t2: P | null, reach: number, tol: number): Run {
  if (pts.length < 2) return [];
  if (!t1 && offLine(pts) <= tol) return [{ line: true, a: pts[0], b: pts[pts.length - 1] }];
  const start = t1 ?? endTangent(pts, 0, 1, reach);
  const end = t2 ?? endTangent(pts, pts.length - 1, -1, reach);
  if (!start || !end) return [{ line: true, a: pts[0], b: pts[pts.length - 1] }];
  return split(pts, start, end, reach, tol, 0);
}

/** The direction leaving point `i` into the samples on side `step`. */
function endTangent(pts: P[], i: number, step: 1 | -1, reach: number): P | null {
  const j = walk(pts, i, step, Math.min(reach, pathLength(pts) / 3), false);
  return unit(sub(pts[j], pts[i]));
}

function split(pts: P[], t1: P, t2: P, reach: number, tol: number, depth: number): Run {
  const fit = fitPoints(pts, t1, t2);
  const local = Math.min(reach, pathLength(pts) / 4);
  const tans = pts.map((_, i) => tangentThrough(pts, i, local, false));
  const turn = cumulativeTurn(tans);
  const curvy = pts.length >= 8 && turn[turn.length - 1] > MAX_TURN_DEGREES;
  if ((fit.error <= tol && !curvy) || pts.length < 4 || depth > 16) return [{ line: false, cubic: fit.cubic }];
  const at = curvy ? extremeNearMiddle(tans, turn) : Math.min(pts.length - 2, Math.max(1, fit.at));
  const back = walk(pts, at, -1, local, false), ahead = walk(pts, at, 1, local, false);
  let tc = unit(sub(pts[back], pts[ahead])) ?? unit(sub(pts[at - 1], pts[at + 1])) ?? { x: -t1.x, y: -t1.y };
  // At an extreme the handles lie flat (horizontal or vertical), as type designers draw them.
  if (curvy) tc = snapToAxis(tc);
  return [
    ...split(pts.slice(0, at + 1), t1, tc, reach, tol, depth + 1),
    ...split(pts.slice(at), { x: -tc.x, y: -tc.y }, t2, reach, tol, depth + 1),
  ];
}

/** How far the tangent has turned, in degrees, by each sample (absolute, cumulative). */
function cumulativeTurn(tans: (P | null)[]): number[] {
  const out: number[] = [];
  let acc = 0;
  let prev: P | null = null;
  for (const t of tans) {
    if (prev && t) acc += Math.abs(Math.atan2(prev.x * t.y - prev.y * t.x, prev.x * t.x + prev.y * t.y)) * (180 / Math.PI);
    if (t) prev = t;
    out.push(acc);
  }
  return out;
}

/** How far a direction is from horizontal or vertical: 0 on an axis, about 0.7 at 45°. */
const offAxis = (t: P) => Math.min(Math.abs(t.x), Math.abs(t.y));

/**
 * Where to split a stretch that turns too far: the sample in its middle half of the
 * turn whose tangent is closest to horizontal or vertical (an extreme), nearest the
 * middle on a tie; the middle of the turn when no extreme is near.
 */
function extremeNearMiddle(tans: (P | null)[], turn: number[]): number {
  const n = tans.length;
  const total = turn[n - 1];
  let middle = 1;
  while (middle < n - 2 && turn[middle] < total / 2) middle++;
  let best = -1, bestScore = Infinity;
  for (let i = 1; i < n - 1; i++) {
    const t = tans[i];
    if (!t || turn[i] < total * 0.25 || turn[i] > total * 0.75) continue;
    const score = offAxis(t) + Math.abs(turn[i] - total / 2) / (total * 100);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  // Within about 20° of an axis counts as an extreme.
  return best >= 0 && offAxis(tans[best]!) < 0.34 ? best : middle;
}

/** A direction within about 10° of an axis, put exactly on it. */
function snapToAxis(t: P): P {
  if (Math.abs(t.x) < 0.17) return { x: 0, y: Math.sign(t.y) || 1 };
  if (Math.abs(t.y) < 0.17) return { x: Math.sign(t.x) || 1, y: 0 };
  return t;
}

// ---------- Path ----------

/**
 * Nodes for the runs, in order: on-curve points smooth inside a run and corners
 * between runs. `smoothSeam` makes a closed path's start smooth (one smooth loop).
 */
function toPath(runs: Run[], closed: boolean, smoothSeam = false): EditPath | null {
  const r = (v: number) => Math.round(v);
  const rp = (p: P) => ({ x: r(p.x), y: r(p.y) });
  // Each piece with whether the point it ends on is smooth.
  const pieces: { piece: Piece; smoothEnd: boolean }[] = [];
  runs.forEach((run, ri) => run.forEach((piece, k) => {
    const lastOfRun = k === run.length - 1;
    const smoothEnd = lastOfRun ? (closed && smoothSeam && ri === runs.length - 1) : true;
    pieces.push({ piece, smoothEnd });
  }));
  const startOf = (p: Piece) => (p.line ? p.a : p.cubic.a);
  const endOf = (p: Piece) => (p.line ? p.b : p.cubic.b);
  // Drop pieces that round to nothing.
  const kept = pieces.filter(({ piece }) => { const a = rp(startOf(piece)), b = rp(endOf(piece)); return a.x !== b.x || a.y !== b.y; });
  if (kept.length === 0 || (closed && kept.length === 1 && kept[0].piece.line)) return null;

  const handle = (q: P): EditNode => ({ ...rp(q), kind: "offcurve", smooth: false });
  const nodes: EditNode[] = [];
  const first = rp(startOf(kept[0].piece));
  const seamSmooth = closed ? kept[kept.length - 1].smoothEnd && !kept[kept.length - 1].piece.line && !kept[0].piece.line : false;
  const closing = kept[kept.length - 1].piece;
  // A closed path's first node carries its closing segment's kind, and that
  // segment's handles come last.
  const firstKind: EditNode["kind"] = closed && !closing.line ? "curve" : "line";
  nodes.push({ ...first, kind: firstKind, smooth: seamSmooth });
  kept.forEach(({ piece, smoothEnd }, k) => {
    const isLast = k === kept.length - 1;
    if (!piece.line) nodes.push(handle(piece.cubic.c1), handle(piece.cubic.c2));
    if (closed && isLast) return; // the closing segment ends on the first node
    const next = kept[k + 1]?.piece;
    const smooth = smoothEnd && !piece.line && !!next && !next.line;
    nodes.push({ ...rp(endOf(piece)), kind: piece.line ? "line" : "curve", smooth });
  });
  return { closed, nodes };
}
