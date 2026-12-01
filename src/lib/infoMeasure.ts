/**
 * SMO-92 · Measuring with the info box (Glyphs Handbook 3.11.1).
 *
 * - One handle selected: its offset (ΔX, ΔY) and length from its on-curve node,
 *   and edits to them.
 * - Two nodes selected: the distance between them, such as a stem width.
 * - Several points selected: X and Y of a chosen point of their bounding box
 *   (the 3×3 picker shared with the Transform panel).
 * - Up/Down in a field steps the value by 1, with Shift by 10.
 *
 * Only `import type` from siblings: Node tests load this file directly.
 */
import type { EditNode, EditPath } from "./outline";

const isOn = (n: EditNode) => n.kind !== "offcurve";
const key = (pi: number, ni: number) => `${pi}:${ni}`;
const parse = (k: string) => k.split(":").map(Number) as [number, number];

function neighbour(p: EditPath, i: number, dir: 1 | -1): number {
  const j = i + dir;
  if (j >= 0 && j < p.nodes.length) return j;
  if (!p.closed) return -1;
  return (j + p.nodes.length) % p.nodes.length;
}

/** For an off-curve point, the on-curve point its handle is drawn to (as in outline.ts). */
function owner(p: EditPath, i: number): number {
  const prev = neighbour(p, i, -1);
  if (prev >= 0 && isOn(p.nodes[prev])) return prev;
  const next = neighbour(p, i, 1);
  if (next >= 0 && isOn(p.nodes[next])) return next;
  return -1;
}

export interface HandleInfo {
  /** The on-curve node the handle belongs to. */
  owner: number;
  dx: number;
  dy: number;
  length: number;
}

/** A handle's offset and length from its node, or null for an on-curve point. */
export function handleInfo(path: EditPath, i: number): HandleInfo | null {
  const n = path.nodes[i];
  if (!n || isOn(n)) return null;
  const o = owner(path, i);
  if (o < 0) return null;
  const dx = n.x - path.nodes[o].x;
  const dy = n.y - path.nodes[o].y;
  return { owner: o, dx, dy, length: Math.hypot(dx, dy) };
}

function withHandle(paths: EditPath[], pi: number, ni: number, x: number, y: number): EditPath[] {
  return paths.map((p, i) => (i !== pi ? p : { ...p, nodes: p.nodes.map((n, j) => (j === ni ? { ...n, x, y } : n)) }));
}

/** The handle moved to `dx`, `dy` from its node. */
export function setHandleOffset(paths: EditPath[], pi: number, ni: number, dx: number, dy: number): EditPath[] {
  const h = handleInfo(paths[pi], ni);
  if (!h) return paths;
  const o = paths[pi].nodes[h.owner];
  return withHandle(paths, pi, ni, o.x + dx, o.y + dy);
}

/** The handle made `length` long along its own direction (a zero-length handle stays put). */
export function setHandleLength(paths: EditPath[], pi: number, ni: number, length: number): EditPath[] {
  const h = handleInfo(paths[pi], ni);
  if (!h || h.length < 1e-9 || !Number.isFinite(length)) return paths;
  const k = length / h.length;
  return setHandleOffset(paths, pi, ni, h.dx * k, h.dy * k);
}

/** With exactly two points selected: the distance between them and its parts. */
export function twoPointDistance(paths: EditPath[], selection: Set<string>): { dx: number; dy: number; distance: number } | null {
  if (selection.size !== 2) return null;
  const [a, b] = [...selection].map(parse).map(([pi, ni]) => paths[pi]?.nodes[ni]);
  if (!a || !b) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { dx: Math.abs(dx), dy: Math.abs(dy), distance: Math.hypot(dx, dy) };
}

/** The bounding box of the selected points (on- and off-curve). */
export function selectedBounds(paths: EditPath[], selection: Set<string>): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let b: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const k of selection) {
    const [pi, ni] = parse(k);
    const n = paths[pi]?.nodes[ni];
    if (!n) continue;
    b = b
      ? { minX: Math.min(b.minX, n.x), minY: Math.min(b.minY, n.y), maxX: Math.max(b.maxX, n.x), maxY: Math.max(b.maxY, n.y) }
      : { minX: n.x, minY: n.y, maxX: n.x, maxY: n.y };
  }
  return b;
}

/** Point `i` of the 3×3 picker (row-major from the top left) of a bounds box. */
export function referencePoint(b: { minX: number; minY: number; maxX: number; maxY: number }, i: number): { x: number; y: number } {
  const xs = [b.minX, (b.minX + b.maxX) / 2, b.maxX];
  const ys = [b.maxY, (b.minY + b.maxY) / 2, b.minY];
  return { x: xs[i % 3], y: ys[Math.floor(i / 3)] };
}

/** The value after Up or Down in a field: 1 per press, 10 with Shift; null for other keys. */
export function stepValue(value: number, keyName: string, shift: boolean): number | null {
  const step = shift ? 10 : 1;
  if (keyName === "ArrowUp") return value + step;
  if (keyName === "ArrowDown") return value - step;
  return null;
}

/** Selection keys of every point, for tests and callers that build selections. */
export const pointKey = key;
