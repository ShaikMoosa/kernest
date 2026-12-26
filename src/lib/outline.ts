// Outline helpers used while editing: SVG output, node topology and shape builders.
// Coordinates are font units, y up. The Rust core is the source of truth for
// exact metrics; these helpers keep the canvas live during a drag.

export type NodeKind = "line" | "curve" | "qcurve" | "offcurve";

export interface EditNode {
  x: number;
  y: number;
  kind: NodeKind;
  smooth: boolean;
  /** Super-smooth (G2): kept where the curvature matches on both sides. */
  g2?: boolean;
}

/** A path drawn with a pen (see Rust `stroke::PathStroke`). */
export type StrokeCap = "butt" | "round" | "square" | "roundInset" | "align" | "alignX" | "alignY";

/** The pen at one place on a stroked path (see Rust `stroke::PenPoint`). */
export interface PenPoint {
  /** Counted in on-curve nodes: 2.5 is halfway along the segment leaving node 2. */
  at: number;
  width?: number;
  height?: number;
  angle?: number;
  position?: number;
  progressionIn?: number;
  progressionOut?: number;
}

export interface PathStroke {
  width: number;
  /** Missing: the same as the width. */
  height?: number;
  position?: number;
  join?: "miter" | "round" | "bevel";
  startCap?: StrokeCap;
  endCap?: StrokeCap;
  fill?: boolean;
  /** Pen points of older files: width by on-curve node number. */
  widths?: Record<string, number>;
  points?: PenPoint[];
  /** A brush glyph drawn along the path instead of a pen. */
  brush?: string;
}

export interface EditPath {
  closed: boolean;
  nodes: EditNode[];
  /** A locked path refuses every edit until unlocked. */
  locked?: boolean;
  /** Drawn with a pen instead of filled. */
  stroke?: PathStroke;
  /** A mask: subtracted from the shapes below it. */
  mask?: boolean;
  /** What the designer calls it, such as "Crossbar". */
  name?: string;
}

export const isOn = (n: EditNode) => n.kind !== "offcurve";

const fmt = (v: number) => String(Math.round(v * 100) / 100);

/** SVG path data for a set of paths (font units, y up). Mirrors `geometry::svg_path` in Rust. */
export function pathsToSvg(paths: EditPath[]): string {
  let d = "";
  for (const p of paths) {
    const n = p.nodes.length;
    const start = p.nodes.findIndex(isOn);
    if (start < 0) continue;
    const order = Array.from({ length: n }, (_, i) => p.nodes[(start + i) % n]);
    const pt = (q: EditNode) => `${fmt(q.x)} ${fmt(q.y)}`;
    d += `M${pt(order[0])}`;
    let offs: EditNode[] = [];
    const seq = p.closed ? [...order.slice(1), order[0]] : order.slice(1);
    for (const q of seq) {
      if (!isOn(q)) {
        offs.push(q);
        continue;
      }
      if (offs.length === 0) d += `L${pt(q)}`;
      else if (offs.length === 1) d += `Q${pt(offs[0])} ${pt(q)}`;
      else if (offs.length === 2 && q.kind !== "qcurve") d += `C${pt(offs[0])} ${pt(offs[1])} ${pt(q)}`;
      else {
        for (let i = 0; i < offs.length - 1; i++) {
          const a = offs[i], b = offs[i + 1];
          d += `Q${pt(a)} ${fmt((a.x + b.x) / 2)} ${fmt((a.y + b.y) / 2)}`;
        }
        d += `Q${pt(offs[offs.length - 1])} ${pt(q)}`;
      }
      offs = [];
    }
    if (p.closed) d += "Z";
  }
  return d;
}

export const clonePaths = (paths: EditPath[]): EditPath[] => paths.map((p) => ({ closed: p.closed, locked: p.locked, stroke: p.stroke, mask: p.mask, name: p.name, nodes: p.nodes.map((n) => ({ ...n })) }));

/** Index of the node before/after `i` in a path, or -1 at the ends of an open path. */
export function neighbour(p: EditPath, i: number, dir: 1 | -1): number {
  const j = i + dir;
  if (j >= 0 && j < p.nodes.length) return j;
  if (!p.closed) return -1;
  return (j + p.nodes.length) % p.nodes.length;
}

/** For an off-curve point, the on-curve point its handle is drawn to. */
export function handleOwner(p: EditPath, i: number): number {
  const prev = neighbour(p, i, -1);
  if (prev >= 0 && isOn(p.nodes[prev])) return prev;
  const next = neighbour(p, i, 1);
  if (next >= 0 && isOn(p.nodes[next])) return next;
  return -1;
}

/** Off-curve points attached to on-curve point `i` (its incoming and outgoing handles). */
export function attachedHandles(p: EditPath, i: number): number[] {
  const out: number[] = [];
  for (const dir of [-1, 1] as const) {
    const j = neighbour(p, i, dir);
    if (j >= 0 && !isOn(p.nodes[j])) out.push(j);
  }
  return out;
}

/** The pen points of a stroked path, older node widths as a point on every node. */
export function penPoints(p: EditPath): PenPoint[] {
  const s = p.stroke;
  if (!s) return [];
  const widths = s.widths ?? {};
  if (s.points?.length || !Object.keys(widths).length) return s.points ?? [];
  return p.nodes.filter(isOn).map((_, i) => ({ at: i, width: widths[i] ?? s.width }));
}

/** Where a place counted in on-curve nodes lies on a path. */
export function pointAt(p: EditPath, at: number): { x: number; y: number } | null {
  const first = p.nodes.findIndex(isOn);
  if (first < 0) return null;
  const nodes = p.closed ? [...p.nodes.slice(first), ...p.nodes.slice(0, first), p.nodes[first]] : p.nodes.slice(first);
  const ons = nodes.flatMap((n, i) => (isOn(n) ? [i] : []));
  const span = Math.min(Math.floor(at), ons.length - 2);
  if (span < 0) return nodes[ons[0]];
  const run = nodes.slice(ons[span], ons[span + 1] + 1);
  const t = Math.min(Math.max(at - span, 0), 1);
  const mix = (a: { x: number; y: number }, b: { x: number; y: number }, u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  // De Casteljau over the control points of one curve.
  const curve = (pts: { x: number; y: number }[], u: number): { x: number; y: number } =>
    pts.length === 1 ? pts[0] : curve(pts.slice(1).map((q, i) => mix(pts[i], q, u)), u);
  const offs = run.slice(1, -1);
  if (!offs.length || (offs.length === 2 && run[run.length - 1].kind === "curve")) return curve(run, t);
  // A quadratic chain: an implied node halfway between each pair of handles.
  const x = t * offs.length;
  const i = Math.min(Math.floor(x), offs.length - 1);
  const start = i === 0 ? run[0] : mix(offs[i - 1], offs[i], 0.5);
  const end = i === offs.length - 1 ? run[run.length - 1] : mix(offs[i], offs[i + 1], 0.5);
  return curve([start, offs[i], end], x - i);
}

export const nodeKey = (pi: number, ni: number) => `${pi}:${ni}`;
export const parseKey = (k: string) => k.split(":").map(Number) as [number, number];

/** Moves the selected nodes by (dx, dy). Handles of moved on-curve points move with them. */
export function moveSelection(base: EditPath[], selection: Set<string>, dx: number, dy: number): EditPath[] {
  const out = clonePaths(base);
  const moved = new Set<string>();
  const move = (pi: number, ni: number) => {
    const k = nodeKey(pi, ni);
    if (moved.has(k)) return;
    moved.add(k);
    out[pi].nodes[ni].x = base[pi].nodes[ni].x + dx;
    out[pi].nodes[ni].y = base[pi].nodes[ni].y + dy;
  };
  for (const k of selection) {
    const [pi, ni] = parseKey(k);
    if (!base[pi]?.nodes[ni]) continue;
    move(pi, ni);
    if (isOn(base[pi].nodes[ni])) for (const h of attachedHandles(base[pi], ni)) move(pi, h);
  }
  return out;
}

/** Deletes the selected on-curve points (and their handles). Paths left with fewer than two points are removed. */
export function deleteSelection(base: EditPath[], selection: Set<string>): EditPath[] {
  const result: EditPath[] = [];
  base.forEach((p, pi) => {
    const drop = new Set<number>();
    p.nodes.forEach((n, ni) => {
      if (!selection.has(nodeKey(pi, ni))) return;
      drop.add(ni);
      if (isOn(n)) attachedHandles(p, ni).forEach((h) => drop.add(h));
    });
    if (drop.size === 0) return result.push(p);
    const kept = p.nodes.filter((_, i) => !drop.has(i)).map((n) => ({ ...n }));
    const nodes = normalizeSegments({ closed: p.closed, nodes: kept });
    if (nodes.filter(isOn).length >= 2) result.push({ closed: p.closed, locked: p.locked, stroke: p.stroke, mask: p.mask, name: p.name, nodes });
  });
  return result;
}

/**
 * Makes every segment valid after points were removed: a cubic keeps exactly two
 * handles, a quadratic run keeps its handles, anything else becomes a straight line.
 */
function normalizeSegments(p: EditPath): EditNode[] {
  const first = p.nodes.findIndex(isOn);
  if (first < 0) return [];
  // Open paths must start on-curve; leading handles there belong to no segment.
  const nodes = p.closed ? [...p.nodes.slice(first), ...p.nodes.slice(0, first)] : p.nodes.slice(first);
  const out: EditNode[] = [nodes[0]];
  let run: EditNode[] = [];
  const close = (n: EditNode) => {
    if (run.length === 2 && n.kind === "curve") return [...run];
    if (run.length >= 1 && n.kind === "qcurve") return [...run];
    n.kind = "line";
    return [];
  };
  for (const n of nodes.slice(1)) {
    if (!isOn(n)) {
      run.push(n);
      continue;
    }
    out.push(...close(n), n);
    run = [];
  }
  if (p.closed) {
    // The trailing run is the segment that ends at the first point.
    out.push(...close(out[0]));
  }
  return out;
}

/** A rectangle path with counter-clockwise (outer) direction. */
export function rectPath(x0: number, y0: number, x1: number, y1: number): EditPath {
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [b, t] = y0 < y1 ? [y0, y1] : [y1, y0];
  const n = (x: number, y: number): EditNode => ({ x, y, kind: "line", smooth: false });
  return { closed: true, nodes: [n(l, b), n(r, b), n(r, t), n(l, t)] };
}

/** An ellipse inside the box, as four smooth cubic segments, counter-clockwise. */
export function ellipsePath(x0: number, y0: number, x1: number, y1: number): EditPath {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
  const k = 0.5523;
  const r = (v: number) => Math.round(v);
  const on = (x: number, y: number): EditNode => ({ x: r(x), y: r(y), kind: "curve", smooth: true });
  const off = (x: number, y: number): EditNode => ({ x: r(x), y: r(y), kind: "offcurve", smooth: false });
  return {
    closed: true,
    nodes: [
      off(cx + rx, cy + ry * k), off(cx + rx * k, cy + ry), on(cx, cy + ry),
      off(cx - rx * k, cy + ry), off(cx - rx, cy + ry * k), on(cx - rx, cy),
      off(cx - rx, cy - ry * k), off(cx - rx * k, cy - ry), on(cx, cy - ry),
      off(cx + rx * k, cy - ry), off(cx + rx, cy - ry * k), on(cx + rx, cy),
    ],
  };
}

/** Applies an affine transform [xx, xy, yx, yy, dx, dy] to every point. */
export function transformPaths(paths: EditPath[], t: number[]): EditPath[] {
  return paths.map((p) => ({
    closed: p.closed,
    locked: p.locked,
    stroke: p.stroke,
    mask: p.mask,
    name: p.name,
    nodes: p.nodes.map((n) => ({ ...n, x: t[0] * n.x + t[2] * n.y + t[4], y: t[1] * n.x + t[3] * n.y + t[5] })),
  }));
}

/** Bounds of the points (on- and off-curve). A quick estimate used by the preview mock. */
export function pointBounds(paths: EditPath[]): { minX: number; maxX: number } | null {
  let minX = Infinity, maxX = -Infinity;
  for (const p of paths) for (const n of p.nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
  }
  return minX === Infinity ? null : { minX, maxX };
}

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/** Bounds of the coordinate pairs in an SVG path string; curve control points are included. */
export function svgBounds(d: string): Bounds | null {
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]), y = Number(nums[i + 1]);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

/** Matrix product of two affines in [xx, xy, yx, yy, dx, dy] order (b acts first). */
export const mulAffine = (a: number[], b: number[]): number[] => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

export const ORIGIN_LABELS = ["Top left", "Top", "Top right", "Left", "Center", "Right", "Bottom left", "Bottom", "Bottom right"];

/** The 9-point origin picker's point `i` (row-major from the top left) of a bounds box. */
export function originPoint(b: Bounds, i: number): { x: number; y: number } {
  const xs = [b.minX, (b.minX + b.maxX) / 2, b.maxX];
  const ys = [b.maxY, (b.minY + b.maxY) / 2, b.minY];
  return { x: xs[i % 3], y: ys[Math.floor(i / 3)] };
}
