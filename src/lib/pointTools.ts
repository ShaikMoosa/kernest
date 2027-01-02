// The point panel's own sums (SMO-534): straightening, and how thick the ink is at
// a point compared with other letters.
import { segmentsOf } from "./editTools.ts";
import { isOn, nodeKey, type EditPath } from "./outline.ts";

type Pt = { x: number; y: number };

/** True when every point of each shape the selection touches is selected. */
export function wholeShapes(paths: EditPath[], selection: ReadonlySet<string>): boolean {
  const touched = new Set([...selection].map((k) => Number(k.split(":")[0])));
  return touched.size > 0 && [...touched].every((pi) => !!paths[pi] && paths[pi].nodes.every((n, ni) => !isOn(n) || selection.has(nodeKey(pi, ni))));
}

/**
 * Turns curves into straight lines: the segments between selected points, or else
 * those touching a selected point. Returns null when there is no curve to straighten.
 */
export function straighten(paths: EditPath[], selection: ReadonlySet<string>): EditPath[] | null {
  let changed = false;
  const next = paths.map((p, pi) => {
    if (p.locked) return p;
    const on = (i: number) => selection.has(nodeKey(pi, i));
    const segs = segmentsOf(p, pi);
    const between = segs.filter((s) => on(s.start) && on(s.end));
    const hit = (between.length ? between : segs.filter((s) => on(s.start) || on(s.end))).filter((s) => s.offs.length);
    if (!hit.length) return p;
    changed = true;
    const gone = new Set(hit.flatMap((s) => s.offs));
    const ends = new Set(hit.map((s) => s.end));
    const corners = new Set(hit.flatMap((s) => [s.start, s.end]));
    const nodes = p.nodes.map((n, i) => ({ ...n, ...(ends.has(i) ? { kind: "line" as const } : {}), ...(corners.has(i) ? { smooth: false, g2: false } : {}) }));
    return { ...p, nodes: nodes.filter((_, i) => !gone.has(i)) };
  });
  return changed ? next : null;
}

/** Closed paths as runs of straight pieces, curves in 24 steps. */
function edges(paths: EditPath[]): [Pt, Pt][] {
  return paths.flatMap((p, pi) => !p.closed ? [] : segmentsOf(p, pi).flatMap((s) => {
    const ctrl: Pt[] = [s.start, ...s.offs, s.end].map((i) => p.nodes[i]);
    const at = (t: number) => {
      let pts = ctrl;
      while (pts.length > 1) pts = pts.slice(1).map((q, i) => ({ x: pts[i].x + (q.x - pts[i].x) * t, y: pts[i].y + (q.y - pts[i].y) * t }));
      return pts[0];
    };
    const steps = s.offs.length ? 24 : 1;
    return Array.from({ length: steps }, (_, i): [Pt, Pt] => [at(i / steps), at((i + 1) / steps)]);
  }));
}

/** Whether a point is in the ink (non-zero winding, so overlapping shapes count once). */
function inked(lines: [Pt, Pt][], at: Pt): boolean {
  let winding = 0;
  for (const [a, b] of lines) {
    if ((a.y <= at.y) === (b.y <= at.y)) continue;
    const x = a.x + ((at.y - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (x > at.x) winding += b.y > a.y ? 1 : -1;
  }
  return winding !== 0;
}

/** The widths of ink met along a line: up and down at `x`, or across at `y`. */
export function inkRuns(paths: EditPath[], line: { x: number } | { y: number }): number[] {
  const across = "y" in line;
  const at = across ? line.y : line.x;
  // Turned over for a line up and down, so one walk does both.
  const crossings = edges(paths).flatMap(([a, b]) => {
    const [a1, a2, b1, b2] = across ? [a.x, a.y, b.x, b.y] : [a.y, a.x, b.y, b.x];
    if ((a2 <= at) === (b2 <= at)) return [];
    return [{ where: a1 + ((at - a2) / (b2 - a2)) * (b1 - a1), way: b2 > a2 ? 1 : -1 }];
  }).sort((p, q) => p.where - q.where);
  const runs: number[] = [];
  let winding = 0;
  let from = 0;
  for (const c of crossings) {
    if (winding === 0) from = c.where;
    winding += c.way;
    if (winding === 0 && c.where - from > 0.5) runs.push(Math.round(c.where - from));
  }
  return runs;
}

export interface Thickness {
  /** "stem" is measured across, "bar" up and down (a crossbar or the top of an arch). */
  axis: "stem" | "bar";
  width: number;
}

/** How far the ink reaches from an on-curve point, square to the outline. */
export function thicknessAt(paths: EditPath[], pi: number, ni: number): Thickness | null {
  const p = paths[pi];
  const node = p?.nodes[ni];
  if (!p?.closed || !node || !isOn(node)) return null;
  const lines = edges(paths);
  const count = p.nodes.length;
  for (const d of [1, -1]) {
    const other = p.nodes[(ni + d + count) % count];
    const length = Math.hypot(other.x - node.x, other.y - node.y);
    if (!length) continue;
    const along = { x: (other.x - node.x) / length, y: (other.y - node.y) / length };
    for (const side of [1, -1]) {
      const n = { x: -along.y * side, y: along.x * side };
      // Just off the point and a little along the outline, clear of the corner itself.
      const from = { x: node.x + along.x * 0.37, y: node.y + along.y * 0.37 };
      const ray = (u: number) => ({ x: from.x + n.x * u, y: from.y + n.y * u });
      if (!inked(lines, ray(0.5))) continue;
      const hits = lines.flatMap(([a, b]) => {
        const e = { x: b.x - a.x, y: b.y - a.y };
        const den = n.x * e.y - n.y * e.x;
        if (Math.abs(den) < 1e-9) return [];
        const u = ((a.x - from.x) * e.y - (a.y - from.y) * e.x) / den;
        const v = ((a.x - from.x) * n.y - (a.y - from.y) * n.x) / den;
        return u > 0.5 && v >= -1e-6 && v <= 1 + 1e-6 ? [u] : [];
      }).sort((x, y) => x - y);
      const edge = hits.find((u) => !inked(lines, ray(u + 0.5)));
      if (edge !== undefined) return { axis: Math.abs(n.x) >= Math.abs(n.y) ? "stem" : "bar", width: Math.round(edge) };
    }
  }
  return null;
}

/** Every thickness in a glyph, one per on-curve point that has one. */
export function thicknesses(paths: EditPath[]): Thickness[] {
  return paths.flatMap((p, pi) => p.nodes.flatMap((_, ni) => thicknessAt(paths, pi, ni) ?? []));
}

/**
 * Sets one thickness beside other letters': those that have the same one, or else
 * how much thinner (negative) or thicker this is than the nearest.
 */
export function compareThickness(mine: Thickness, others: { name: string; all: Thickness[] }[]): { same: string[] } | { diff: number; name: string } | null {
  const near = others.flatMap(({ name, all }) => {
    const diffs = all.filter((o) => o.axis === mine.axis).map((o) => mine.width - o.width);
    return diffs.length ? [{ name, diff: diffs.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) }] : [];
  });
  if (!near.length) return null;
  const same = near.filter((o) => Math.abs(o.diff) <= 1).map((o) => o.name);
  return same.length ? { same } : near.reduce((a, b) => (Math.abs(b.diff) < Math.abs(a.diff) ? b : a));
}
