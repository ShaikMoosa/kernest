/**
 * SMO-48 (Handbook 4.1, 4.2): the palette's Fit Curve and Dimensions panels.
 * Fit Curve sets a cubic segment's handles to a percentage of the way from each
 * end point to where the two handle lines cross; Dimensions compares the distance
 * between two selected nodes with the masters' stems. Type-only imports, so the
 * Node test runner can load it.
 */
import type { EditNode, EditPath } from "./outline";

interface P { x: number; y: number }

const isOn = (n: EditNode) => n.kind !== "offcurve";
const keyOf = (pi: number, ni: number) => `${pi}:${ni}`;

/** A cubic segment by node indexes: start, its two handles, end. */
interface CubicRef { pi: number; a: number; h1: number; h2: number; b: number }

/** Every cubic segment of the paths, with node indexes into each path. */
function cubics(paths: EditPath[]): CubicRef[] {
  const out: CubicRef[] = [];
  paths.forEach((p, pi) => {
    const n = p.nodes.length;
    p.nodes.forEach((node, b) => {
      if (node.kind !== "curve") return;
      const h2 = (b - 1 + n) % n, h1 = (b - 2 + n) % n, a = (b - 3 + n) % n;
      if (!p.closed && b < 3) return;
      if (p.nodes[h1].kind !== "offcurve" || p.nodes[h2].kind !== "offcurve" || !isOn(p.nodes[a])) return;
      out.push({ pi, a, h1, h2, b });
    });
  });
  return out;
}

/**
 * A corner further than this many times the segment's chord from either end point is
 * no real corner: the handles are close to parallel, as on half of a two-node circle
 * (about 150° of arc stays within it). Scaling handles toward such a corner would
 * throw the curve far off, so those segments are left alone.
 */
export const MAX_CORNER_REACH = 2;

/**
 * Where the line from `a` through `h1` meets the line from `b` through `h2`, as
 * the fractions along each handle (1 = the handle's own length). Null when the
 * handles are parallel, point away from each other, or meet too far away
 * ([`MAX_CORNER_REACH`]), so there is no corner to measure against.
 */
function crossing(a: P, h1: P, h2: P, b: P): { s: number; t: number } | null {
  const d1 = { x: h1.x - a.x, y: h1.y - a.y }, d2 = { x: h2.x - b.x, y: h2.y - b.y };
  const den = d1.x * d2.y - d1.y * d2.x;
  const scale = Math.hypot(d1.x, d1.y) * Math.hypot(d2.x, d2.y);
  if (!scale || Math.abs(den) < 1e-6 * scale) return null;
  const w = { x: b.x - a.x, y: b.y - a.y };
  const s = (w.x * d2.y - w.y * d2.x) / den;
  const t = (w.x * d1.y - w.y * d1.x) / den;
  if (!(s > 0) || !(t > 0)) return null;
  const chord = Math.hypot(w.x, w.y);
  const reach = Math.max(s * Math.hypot(d1.x, d1.y), t * Math.hypot(d2.x, d2.y));
  if (!chord || reach > MAX_CORNER_REACH * chord) return null;
  return { s, t };
}

/** A segment counts as selected when both its ends, or either of its handles, are. */
function picked(sel: ReadonlySet<string>, c: CubicRef): boolean {
  const k = (ni: number) => sel.has(keyOf(c.pi, ni));
  return (k(c.a) && k(c.b)) || k(c.h1) || k(c.h2);
}

/**
 * Fit Curve: the selected cubic segments with each handle set to `percent` of the
 * way from its end point to the corner where the handle lines cross. Segments with
 * parallel or diverging handles, or handles that would meet far beyond the segment,
 * are left as they are. Null when nothing changes.
 */
export function setTension(paths: EditPath[], selection: ReadonlySet<string>, percent: number): EditPath[] | null {
  const f = percent / 100;
  let changed = false;
  const out = paths.map((p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n })) }));
  for (const c of cubics(paths)) {
    if (!picked(selection, c) || paths[c.pi].locked) continue;
    const ns = out[c.pi].nodes;
    const a = ns[c.a], h1 = ns[c.h1], h2 = ns[c.h2], b = ns[c.b];
    const x = crossing(a, h1, h2, b);
    if (!x) continue;
    const corner = { x: a.x + (h1.x - a.x) * x.s, y: a.y + (h1.y - a.y) * x.s };
    const n1 = { x: Math.round(a.x + (corner.x - a.x) * f), y: Math.round(a.y + (corner.y - a.y) * f) };
    const n2 = { x: Math.round(b.x + (corner.x - b.x) * f), y: Math.round(b.y + (corner.y - b.y) * f) };
    if (n1.x !== h1.x || n1.y !== h1.y || n2.x !== h2.x || n2.y !== h2.y) changed = true;
    ns[c.h1] = { ...h1, ...n1 };
    ns[c.h2] = { ...h2, ...n2 };
  }
  return changed ? out : null;
}

/**
 * The selected segments' tension in percent (the mean over both handles of each),
 * rounded, or null when no selected segment has a corner to measure against.
 * `mixed` is true when the selected segments differ by more than 1%.
 */
export function currentTension(paths: EditPath[], selection: ReadonlySet<string>): { percent: number; mixed: boolean } | null {
  const values: number[] = [];
  for (const c of cubics(paths)) {
    if (!picked(selection, c)) continue;
    const ns = paths[c.pi].nodes;
    const x = crossing(ns[c.a], ns[c.h1], ns[c.h2], ns[c.b]);
    if (x) values.push(((1 / x.s + 1 / x.t) / 2) * 100);
  }
  if (!values.length) return null;
  let sum = 0, lo = Infinity, hi = -Infinity;
  for (const v of values) { sum += v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return { percent: Math.round(sum / values.length), mixed: hi - lo > 1 };
}

/**
 * The Fit Curve buttons: `count` percentages evenly from `min` to `max`, rounded,
 * in order. Ends are swapped when given the wrong way round.
 */
export function tensionPresets(min: number, max: number, count = 8): number[] {
  const [lo, hi] = min <= max ? [min, max] : [max, min];
  if (count < 2) return [Math.round(lo)];
  return Array.from({ length: count }, (_, i) => Math.round(lo + ((hi - lo) * i) / (count - 1)));
}

// ---------- Dimensions ----------

export interface StemLike { name: string; horizontal: boolean; value: number }

/**
 * The horizontal and vertical distance between the two selected on-curve nodes,
 * or null unless exactly two are selected.
 */
export function selectionSpan(paths: EditPath[], selection: ReadonlySet<string>): { dx: number; dy: number } | null {
  const pts: P[] = [];
  for (const k of selection) {
    const [pi, ni] = k.split(":").map(Number);
    const n = paths[pi]?.nodes[ni];
    if (n && isOn(n)) pts.push(n);
  }
  if (pts.length !== 2) return null;
  return { dx: Math.abs(pts[1].x - pts[0].x), dy: Math.abs(pts[1].y - pts[0].y) };
}

/**
 * Whether a stem matches the selection: vertical stems are measured across (dx),
 * horizontal stems up and down (dy), within half a unit.
 */
export function stemMatches(stem: StemLike, span: { dx: number; dy: number } | null): boolean {
  if (!span) return false;
  const d = stem.horizontal ? span.dy : span.dx;
  return Math.abs(d - stem.value) <= 0.5;
}
