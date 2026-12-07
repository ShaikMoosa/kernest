/**
 * SMO-45 (Handbook 3.2.9, 3.2.10): duplicating by Alt-dragging, deleting nodes while
 * keeping the curve's shape, and deleting segments to open a path. Kept apart from
 * the component so the Node test runner can load it (type-only imports).
 */
import type { EditNode, EditPath } from "./outline";

const isOn = (n: EditNode) => n.kind !== "offcurve";
const keyOf = (pi: number, ni: number) => `${pi}:${ni}`;

interface P { x: number; y: number }
/** A segment between two on-curve points as a cubic; lines have handles at thirds. */
interface Seg { a: P; c1: P; c2: P; b: P; line: boolean; quad: boolean }

// ---------- Alt-drag duplicate ----------

/**
 * The paths whose every on-curve node is selected, when the selection is made of
 * whole paths (and/or components); `null` when some path is only partly selected,
 * where Alt-drag keeps moving the bare points (SMO-91).
 */
export function wholePaths(paths: EditPath[], selection: ReadonlySet<string>, components: number): number[] | null {
  const touched = new Set<number>();
  for (const k of selection) touched.add(Number(k.split(":")[0]));
  const whole: number[] = [];
  for (const pi of touched) {
    const p = paths[pi];
    if (!p) continue;
    const all = p.nodes.every((n, ni) => !isOn(n) || selection.has(keyOf(pi, ni)));
    if (!all) return null;
    whole.push(pi);
  }
  if (whole.length === 0 && components === 0) return null;
  return whole.sort((a, b) => a - b);
}

/**
 * Alt-drag: the selection moves as usual and copies of the originals stay where
 * they were, appended after everything else so no selected index changes.
 */
export function withCopies<T>(moved: T[], base: T[], picked: Iterable<number>, clone: (x: T) => T): T[] {
  return [...moved, ...[...picked].map((i) => clone(base[i]))];
}

// ---------- Segments of a path ----------

function segmentsOf(p: EditPath): { on: number[]; segs: Seg[] } | null {
  const on = p.nodes.flatMap((n, i) => (isOn(n) ? [i] : []));
  if (on.length < 2) return null;
  const count = p.closed ? on.length : on.length - 1;
  const segs: Seg[] = [];
  for (let k = 0; k < count; k++) {
    const i = on[k], j = on[(k + 1) % on.length];
    const handles: EditNode[] = [];
    for (let h = (i + 1) % p.nodes.length; h !== j; h = (h + 1) % p.nodes.length) handles.push(p.nodes[h]);
    const a = p.nodes[i], b = p.nodes[j];
    if (b.kind === "curve" && handles.length === 2) {
      segs.push({ a, c1: handles[0], c2: handles[1], b, line: false, quad: false });
    } else {
      const third = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      segs.push({ a, c1: third(1 / 3), c2: third(2 / 3), b, line: handles.length === 0, quad: b.kind === "qcurve" || handles.length > 0 });
    }
  }
  return { on, segs };
}

const at = (s: Seg, t: number): P => {
  const u = 1 - t;
  return {
    x: u * u * u * s.a.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.b.x,
    y: u * u * u * s.a.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.b.y,
  };
};

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const len = (p: P) => Math.hypot(p.x, p.y);
const unit = (p: P): P | null => { const l = len(p); return l > 1e-9 ? { x: p.x / l, y: p.y / l } : null; };

/**
 * One cubic through `a` and `b` that follows the given segments: the end tangents
 * keep their directions and the handle lengths are fitted by least squares over
 * points along the original (Schneider's method).
 */
export function fitCubic(segs: Seg[]): { c1: P; c2: P } {
  const a = segs[0].a, b = segs[segs.length - 1].b;
  const first = segs[0], last = segs[segs.length - 1];
  const t1 = unit(sub(first.c1, a)) ?? unit(sub(first.c2, a)) ?? unit(sub(b, a)) ?? { x: 1, y: 0 };
  const t2 = unit(sub(last.c2, b)) ?? unit(sub(last.c1, b)) ?? unit(sub(a, b)) ?? { x: -1, y: 0 };
  const pts: P[] = [a];
  for (const s of segs) for (let i = 1; i <= 16; i++) pts.push(at(s, i / 16));
  // Chord-length parameters, then refined (below) by Newton steps toward the
  // closest point on each new fit.
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = d[d.length - 1] || 1;
  let ts = d.map((v) => v / total);
  let fit = solve(a, b, t1, t2, pts, ts);
  for (let iter = 0; iter < 8; iter++) {
    const s: Seg = { a, c1: fit.c1, c2: fit.c2, b, line: false, quad: false };
    ts = ts.map((t, i) => newton(s, pts[i], t));
    fit = solve(a, b, t1, t2, pts, ts);
  }
  return fit;
}

/** One Newton step toward the parameter of the point on `s` closest to `p`. */
function newton(s: Seg, p: P, t: number): number {
  const u = 1 - t;
  const q = at(s, t);
  const d1 = {
    x: 3 * (u * u * (s.c1.x - s.a.x) + 2 * u * t * (s.c2.x - s.c1.x) + t * t * (s.b.x - s.c2.x)),
    y: 3 * (u * u * (s.c1.y - s.a.y) + 2 * u * t * (s.c2.y - s.c1.y) + t * t * (s.b.y - s.c2.y)),
  };
  const d2 = {
    x: 6 * (u * (s.c2.x - 2 * s.c1.x + s.a.x) + t * (s.b.x - 2 * s.c2.x + s.c1.x)),
    y: 6 * (u * (s.c2.y - 2 * s.c1.y + s.a.y) + t * (s.b.y - 2 * s.c2.y + s.c1.y)),
  };
  const num = (q.x - p.x) * d1.x + (q.y - p.y) * d1.y;
  const den = d1.x * d1.x + d1.y * d1.y + (q.x - p.x) * d2.x + (q.y - p.y) * d2.y;
  if (!den) return t;
  return Math.min(1, Math.max(0, t - num / den));
}

/** Least-squares handle lengths along the end tangents for the given parameters. */
function solve(a: P, b: P, t1: P, t2: P, pts: P[], ts: number[]): { c1: P; c2: P } {
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  pts.forEach((p, i) => {
    const t = ts[i], u = 1 - t;
    const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    const A1 = { x: t1.x * b1, y: t1.y * b1 }, A2 = { x: t2.x * b2, y: t2.y * b2 };
    c00 += A1.x * A1.x + A1.y * A1.y;
    c01 += A1.x * A2.x + A1.y * A2.y;
    c11 += A2.x * A2.x + A2.y * A2.y;
    const r = { x: p.x - (a.x * (b0 + b1) + b.x * (b2 + b3)), y: p.y - (a.y * (b0 + b1) + b.y * (b2 + b3)) };
    x0 += A1.x * r.x + A1.y * r.y;
    x1 += A2.x * r.x + A2.y * r.y;
  });
  const det = c00 * c11 - c01 * c01;
  let alpha = det !== 0 ? (x0 * c11 - c01 * x1) / det : 0;
  let beta = det !== 0 ? (c00 * x1 - c01 * x0) / det : 0;
  const chord = len(sub(b, a));
  if (!(alpha > chord * 1e-3) || !(beta > chord * 1e-3) || !Number.isFinite(alpha + beta)) alpha = beta = chord / 3;
  return { c1: { x: a.x + t1.x * alpha, y: a.y + t1.y * alpha }, c2: { x: b.x + t2.x * beta, y: b.y + t2.y * beta } };
}

/** Rebuilds a path's nodes from on-curve points and the segments between them. */
function rebuild(p: EditPath, ons: EditNode[], segs: (Seg | null)[], closed: boolean): EditPath {
  const r = (v: number) => Math.round(v);
  const nodes: EditNode[] = [];
  const handle = (q: P): EditNode => ({ x: r(q.x), y: r(q.y), kind: "offcurve", smooth: false });
  const kindOf = (s: Seg | null): EditNode["kind"] => (!s || s.line ? "line" : "curve");
  ons.forEach((n, k) => {
    const incoming = k === 0 ? (closed ? segs[segs.length - 1] : null) : segs[k - 1];
    if (k > 0 && incoming && !incoming.line) nodes.push(handle(incoming.c1), handle(incoming.c2));
    nodes.push({ ...n, kind: k === 0 && !closed ? "line" : kindOf(incoming) });
  });
  const closing = closed ? segs[segs.length - 1] : null;
  if (closing && !closing.line) nodes.push(handle(closing.c1), handle(closing.c2));
  return { ...p, closed, nodes };
}

// ---------- Delete keeping the shape ----------

/**
 * Delete (SMO-45): removes the selected on-curve nodes, and each run of removed
 * nodes between two kept ones becomes one curve fitted to the old outline (a line
 * where everything removed was straight). Ends of open paths are just dropped.
 * Returns null when no on-curve node is selected or a path uses quadratic curves,
 * so the caller falls back to the plain delete.
 */
export function deleteKeepingShape(paths: EditPath[], selection: ReadonlySet<string>): EditPath[] | null {
  let any = false;
  const out: EditPath[] = [];
  for (const [pi, p] of paths.entries()) {
    const picked = p.nodes.flatMap((n, ni) => (isOn(n) && selection.has(keyOf(pi, ni)) ? [ni] : []));
    if (picked.length === 0 || p.locked) { out.push(p); continue; }
    any = true;
    const parsed = segmentsOf(p);
    if (!parsed || parsed.segs.some((s) => s.quad)) return null;
    const { on, segs } = parsed;
    const keep = on.map((i) => !picked.includes(i));
    if (keep.filter(Boolean).length < 2) continue; // too little left: the path goes
    const ons: EditNode[] = [];
    const newSegs: (Seg | null)[] = [];
    if (p.closed) {
      // Start at a kept node and walk around once.
      const start = keep.indexOf(true);
      let k = start;
      do {
        const run: Seg[] = [];
        let j = k;
        do { run.push(segs[j]); j = (j + 1) % on.length; } while (!keep[j]);
        ons.push(p.nodes[on[k]]);
        newSegs.push(merge(run));
        k = j;
      } while (k !== start);
      out.push(rebuild(p, ons, newSegs, true));
    } else {
      let k = keep.indexOf(true);
      const lastKept = keep.lastIndexOf(true);
      ons.push(p.nodes[on[k]]);
      while (k < lastKept) {
        const run: Seg[] = [];
        let j = k;
        do { run.push(segs[j]); j++; } while (!keep[j]);
        ons.push(p.nodes[on[j]]);
        newSegs.push(merge(run));
        k = j;
      }
      out.push(rebuild(p, ons, newSegs, false));
    }
  }
  return any ? out : null;
}

function merge(run: Seg[]): Seg {
  if (run.length === 1) return run[0];
  const a = run[0].a, b = run[run.length - 1].b;
  if (run.every((s) => s.line)) return { a, b, c1: a, c2: b, line: true, quad: false };
  const { c1, c2 } = fitCubic(run);
  return { a, b, c1, c2, line: false, quad: false };
}

// ---------- Alt+Delete: delete segments ----------

/**
 * Alt+Delete (SMO-45): removes each segment whose two end nodes are selected,
 * keeping the nodes. A closed path opens there; an open path splits in two. Returns
 * null when no whole segment is selected.
 */
export function deleteSegments(paths: EditPath[], selection: ReadonlySet<string>): EditPath[] | null {
  let any = false;
  const out: EditPath[] = [];
  for (const [pi, p] of paths.entries()) {
    const parsed = p.locked ? null : segmentsOf(p);
    if (!parsed) { out.push(p); continue; }
    const { on, segs } = parsed;
    const cut = segs.map((_, k) => selection.has(keyOf(pi, on[k])) && selection.has(keyOf(pi, on[(k + 1) % on.length])));
    if (!cut.includes(true)) { out.push(p); continue; }
    any = true;
    // Walk the segments from just after a cut, collecting open pieces.
    const n = segs.length;
    const first = p.closed ? (cut.indexOf(true) + 1) % on.length : 0;
    let piece: { ons: EditNode[]; segs: Seg[] } = { ons: [p.nodes[on[first]]], segs: [] };
    const flush = () => {
      if (piece.segs.length > 0) out.push(rebuild(p, piece.ons, piece.segs, false));
    };
    for (let step = 0; step < n; step++) {
      const k = (first + step) % on.length;
      const next = p.nodes[on[(k + 1) % on.length]];
      if (cut[k]) {
        flush();
        piece = { ons: [next], segs: [] };
      } else {
        piece.segs.push(segs[k]);
        piece.ons.push(next);
      }
    }
    flush();
  }
  return any ? out : null;
}
