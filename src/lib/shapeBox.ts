// The box around a picked shape (SMO-510): its eight resize handles, the scale a drag
// of one gives, rotation about its middle, and the gaps between two boxes.

export interface Box { minX: number; minY: number; maxX: number; maxY: number }
export interface Point { x: number; y: number }

/** How far, on screen, the box and its handles stand off the shape, clear of its points. */
export const BOX_PAD = 7;
export const padded = (b: Box, by: number): Box => ({ minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by });

/** Handle positions as fractions of the box, x then y (font units: y up). */
export const HANDLES: readonly (readonly [number, number])[] = [
  [0, 1], [0.5, 1], [1, 1], [1, 0.5], [1, 0], [0.5, 0], [0, 0], [0, 0.5],
];

export function handlePoint(b: Box, i: number): Point {
  const [fx, fy] = HANDLES[i];
  return { x: b.minX + (b.maxX - b.minX) * fx, y: b.minY + (b.maxY - b.minY) * fy };
}

/** The fixed point and scale factors for dragging handle `i` to `to`. `proportional`
 *  keeps the shape's ratio (Shift); `centred` scales about the middle (Alt). */
export function resizeFor(b: Box, i: number, to: Point, proportional: boolean, centred: boolean): { origin: Point; sx: number; sy: number } {
  const [fx, fy] = HANDLES[i];
  const from = handlePoint(b, i);
  const origin = centred
    ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }
    : { x: b.minX + (b.maxX - b.minX) * (1 - fx), y: b.minY + (b.maxY - b.minY) * (1 - fy) };
  const factor = (axis: "x" | "y", moving: boolean) => {
    const span = from[axis] - origin[axis];
    return moving && Math.abs(span) > 1e-9 ? (to[axis] - origin[axis]) / span : 1;
  };
  let sx = factor("x", fx !== 0.5);
  let sy = factor("y", fy !== 0.5);
  if (proportional) {
    const s = fx === 0.5 ? Math.abs(sy) : fy === 0.5 ? Math.abs(sx) : Math.max(Math.abs(sx), Math.abs(sy));
    sx = fx === 0.5 ? s : s * (Math.sign(sx) || 1);
    sy = fy === 0.5 ? s : s * (Math.sign(sy) || 1);
  }
  return { origin, sx, sy };
}

/** The turn in degrees from the drag's start to `to` about `centre`; Shift snaps to 15°. */
export function turnBy(centre: Point, start: Point, to: Point, snap: boolean): number {
  const a = Math.atan2(to.y - centre.y, to.x - centre.x) - Math.atan2(start.y - centre.y, start.x - centre.x);
  const deg = (a * 180) / Math.PI;
  return snap ? Math.round(deg / 15) * 15 : deg;
}

export function rotatePoint(p: Point, centre: Point, degrees: number): Point {
  const r = (degrees * Math.PI) / 180;
  const dx = p.x - centre.x, dy = p.y - centre.y;
  return { x: Math.round(centre.x + dx * Math.cos(r) - dy * Math.sin(r)), y: Math.round(centre.y + dx * Math.sin(r) + dy * Math.cos(r)) };
}

export interface Gap { from: Point; to: Point; length: number }

/** The clear space between two boxes across and up, for the Alt+hover distances. */
export function gaps(a: Box, b: Box): Gap[] {
  const out: Gap[] = [];
  const mid = (lo1: number, hi1: number, lo2: number, hi2: number) => (Math.max(lo1, lo2) + Math.min(hi1, hi2)) / 2;
  const x = b.minX >= a.maxX ? [a.maxX, b.minX] : a.minX >= b.maxX ? [b.maxX, a.minX] : null;
  if (x) {
    const y = mid(a.minY, a.maxY, b.minY, b.maxY);
    out.push({ from: { x: x[0], y }, to: { x: x[1], y }, length: x[1] - x[0] });
  }
  const y = b.minY >= a.maxY ? [a.maxY, b.minY] : a.minY >= b.maxY ? [b.maxY, a.minY] : null;
  if (y) {
    const atX = mid(a.minX, a.maxX, b.minX, b.maxX);
    out.push({ from: { x: atX, y: y[0] }, to: { x: atX, y: y[1] }, length: y[1] - y[0] });
  }
  return out;
}
