/**
 * Least-squares cubic fitting (Schneider, "An Algorithm for Automatically Fitting
 * Digitized Curves", Graphics Gems 1990). Shared by curve-keeping node deletion
 * (SMO-45) and the Pencil tool (SMO-47). No imports, so the Node test runner can
 * load it directly.
 */

export interface P { x: number; y: number }
/** A cubic Bézier from `a` to `b` with handles `c1` and `c2`. */
export interface Cubic { a: P; c1: P; c2: P; b: P }

export const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
export const len = (p: P) => Math.hypot(p.x, p.y);
export const unit = (p: P): P | null => { const l = len(p); return l > 1e-9 ? { x: p.x / l, y: p.y / l } : null; };

/** The point at parameter `t` on the cubic. */
export function bezierAt(s: Cubic, t: number): P {
  const u = 1 - t;
  return {
    x: u * u * u * s.a.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.b.x,
    y: u * u * u * s.a.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.b.y,
  };
}

/** Parameters 0…1 by cumulative chord length. */
export function chordParams(pts: P[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + len(sub(pts[i], pts[i - 1])));
  const total = d[d.length - 1] || 1;
  return d.map((v) => v / total);
}

/**
 * One cubic from the first to the last point that follows the points between:
 * the handles point along `t1` (leaving the start) and `t2` (arriving at the end,
 * pointing back from it), with lengths fitted by least squares. Parameters start by
 * chord length and are refined by Newton steps toward each point's closest spot on
 * the fit. Also returns the largest distance from a point to the fit, and where.
 */
export function fitPoints(pts: P[], t1: P, t2: P, rounds = 8): { cubic: Cubic; error: number; at: number } {
  const a = pts[0], b = pts[pts.length - 1];
  let ts = chordParams(pts);
  let cubic = solve(a, b, t1, t2, pts, ts);
  for (let i = 0; i < rounds; i++) {
    const c = cubic;
    ts = ts.map((t, k) => newton(c, pts[k], t));
    cubic = solve(a, b, t1, t2, pts, ts);
  }
  let error = 0, worst = Math.floor(pts.length / 2);
  pts.forEach((p, k) => {
    const e = len(sub(bezierAt(cubic, ts[k]), p));
    if (e > error) { error = e; worst = k; }
  });
  return { cubic, error, at: worst };
}

/** One Newton step toward the parameter of the point on `s` closest to `p`. */
function newton(s: Cubic, p: P, t: number): number {
  const u = 1 - t;
  const q = bezierAt(s, t);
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
function solve(a: P, b: P, t1: P, t2: P, pts: P[], ts: number[]): Cubic {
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
  return { a, c1: { x: a.x + t1.x * alpha, y: a.y + t1.y * alpha }, c2: { x: b.x + t2.x * beta, y: b.y + t2.y * beta }, b };
}
