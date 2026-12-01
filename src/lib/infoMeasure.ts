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

/**
 * SMO-44 · The selected points scaled by `sx`, `sy` around `origin`. Handles of a
 * selected node scale with it even when they aren't selected themselves, so a
 * curve keeps its shape.
 */
export function scaleSelection(
  paths: EditPath[], selection: Set<string>, sx: number, sy: number, origin: { x: number; y: number },
): EditPath[] {
  const moving = new Set<string>();
  for (const k of selection) {
    const [pi, ni] = parse(k);
    const p = paths[pi];
    if (!p?.nodes[ni]) continue;
    moving.add(k);
    if (isOn(p.nodes[ni])) {
      for (const dir of [-1, 1] as const) {
        const j = neighbour(p, ni, dir);
        if (j >= 0 && !isOn(p.nodes[j])) moving.add(key(pi, j));
      }
    }
  }
  return paths.map((p, pi) => ({
    ...p,
    nodes: p.nodes.map((n, ni) => (moving.has(key(pi, ni))
      ? { ...n, x: origin.x + (n.x - origin.x) * sx, y: origin.y + (n.y - origin.y) * sy }
      : n)),
  }));
}

/** SMO-44 · How many nodes (on-curve), handles and paths a selection touches. */
export function selectionCounts(paths: EditPath[], selection: Set<string>): { nodes: number; handles: number; paths: number } {
  let nodes = 0;
  let handles = 0;
  const touched = new Set<number>();
  for (const k of selection) {
    const [pi, ni] = parse(k);
    const n = paths[pi]?.nodes[ni];
    if (!n) continue;
    touched.add(pi);
    if (isOn(n)) nodes++;
    else handles++;
  }
  return { nodes, handles, paths: touched.size };
}

/**
 * SMO-44 · A typed field value with arithmetic: a number or an expression
 * (`300+20`, `(1+2)*3`), or an operation on the current value (`+10`, `*2`, `/2`).
 * A leading minus is a negative number, as typed. Null when it can't be read.
 */
export function evalField(text: string, current: number): number | null {
  const s = text.replace(/[−–]/g, "-").replace(/[×]/g, "*").replace(/÷/g, "/").replace(/\s+/g, "");
  if (s === "") return null;
  const relative = /^[+*/]/.test(s);
  const expr = relative ? `${current}${s}` : s;
  if (!/^[-+*/().0-9]+$/.test(expr)) return null;
  // A small recursive-descent parser: no eval.
  let i = 0;
  const peek = () => expr[i];
  const num = (): number | null => {
    if (peek() === "(") {
      i++;
      const v = sum();
      if (peek() !== ")") return null;
      i++;
      return v;
    }
    if (peek() === "-" || peek() === "+") {
      const sign = expr[i++] === "-" ? -1 : 1;
      const v = num();
      return v === null ? null : sign * v;
    }
    const m = /^\d*\.?\d+|^\d+\./.exec(expr.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const product = (): number | null => {
    let v = num();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = expr[i++];
      const r = num();
      if (r === null) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = expr[i++];
      const r = product();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return v !== null && i === expr.length && Number.isFinite(v) ? v : null;
}
