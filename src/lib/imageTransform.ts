/**
 * Geometry of a placed image: where its corners are, and what dragging a handle or
 * applying a transform does to it. An image point (p) lands on the canvas at
 * (x, y) + rotate(angle) · (scaleX·p.x, scaleY·p.y), in font units with y up.
 */
import type { LayerImage } from "./backend";

export interface Point { x: number; y: number }

/** The part of the image shown: [x, y, width, height] in image points. */
export type Crop = [number, number, number, number];

export const shownPart = (im: LayerImage, width: number, height: number): Crop => (im.crop ?? [0, 0, width, height]) as Crop;

const turn = (p: Point, degrees: number): Point => {
  const r = (degrees * Math.PI) / 180;
  return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) };
};

export function toCanvas(im: LayerImage, p: Point): Point {
  const q = turn({ x: p.x * im.scaleX, y: p.y * im.scaleY }, im.angle ?? 0);
  return { x: im.x + q.x, y: im.y + q.y };
}

export function toImage(im: LayerImage, w: Point): Point {
  const q = turn({ x: w.x - im.x, y: w.y - im.y }, -(im.angle ?? 0));
  return { x: q.x / im.scaleX, y: q.y / im.scaleY };
}

/** The shown part's corners in image points, going round: opposite corners are two apart. */
function localCorners([x, y, w, h]: Crop): Point[] {
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
}

export const corners = (im: LayerImage, crop: Crop): Point[] => localCorners(crop).map((p) => toCanvas(im, p));

export function center(im: LayerImage, crop: Crop): Point {
  return toCanvas(im, { x: crop[0] + crop[2] / 2, y: crop[1] + crop[3] / 2 });
}

/** The image with its position changed so that image point `local` lands on `world`. */
function pinned(im: LayerImage, local: Point, world: Point): LayerImage {
  const at = toCanvas({ ...im, x: 0, y: 0 }, local);
  return { ...im, x: world.x - at.x, y: world.y - at.y };
}

/** Drags corner `corner` to `target`, the opposite corner staying put. Keeps the
 *  proportions unless `free`. Returns the image unchanged if it would vanish or flip. */
export function resize(im: LayerImage, crop: Crop, corner: number, target: Point, free: boolean): LayerImage {
  const local = localCorners(crop);
  const from = local[corner], anchor = local[(corner + 2) % 4];
  const anchorAt = toCanvas(im, anchor);
  const d = turn({ x: target.x - anchorAt.x, y: target.y - anchorAt.y }, -(im.angle ?? 0));
  const span = { x: from.x - anchor.x, y: from.y - anchor.y };
  // The diagonal as it is now, before rotation.
  const now = { x: im.scaleX * span.x, y: im.scaleY * span.y };
  let fx: number, fy: number;
  if (free) {
    fx = d.x / now.x;
    fy = d.y / now.y;
  } else {
    fx = fy = (d.x * now.x + d.y * now.y) / (now.x * now.x + now.y * now.y);
  }
  // At least one font unit each way.
  if (!(fx * Math.abs(now.x) >= 1 && fy * Math.abs(now.y) >= 1)) return im;
  return pinned({ ...im, scaleX: im.scaleX * fx, scaleY: im.scaleY * fy }, anchor, anchorAt);
}

/** Turns the image about the middle of its shown part, by as much as the pointer
 *  went from `start` to `target`; `snap` steps in 15°. */
export function rotate(im: LayerImage, crop: Crop, start: Point, target: Point, snap: boolean): LayerImage {
  const c = center(im, crop);
  const by = ((Math.atan2(target.y - c.y, target.x - c.x) - Math.atan2(start.y - c.y, start.x - c.x)) * 180) / Math.PI;
  let angle = (im.angle ?? 0) + by;
  if (snap) angle = Math.round(angle / 15) * 15;
  angle = ((angle % 360) + 540) % 360 - 180;
  return pinned({ ...im, angle: Math.round(angle * 100) / 100 }, { x: crop[0] + crop[2] / 2, y: crop[1] + crop[3] / 2 }, c);
}

/** Drags corner `corner` of the shown part; the picture itself doesn't move. */
export function cropTo(im: LayerImage, width: number, height: number, corner: number, target: Point): LayerImage {
  const local = localCorners(shownPart(im, width, height));
  const anchor = local[(corner + 2) % 4];
  const p = toImage(im, target);
  const x = Math.min(width, Math.max(0, p.x)), y = Math.min(height, Math.max(0, p.y));
  // The dragged corner stays on its own side of the opposite one.
  const leftward = local[corner].x < anchor.x, downward = local[corner].y < anchor.y;
  const x0 = leftward ? Math.min(x, anchor.x - 1) : anchor.x, x1 = leftward ? anchor.x : Math.max(x, anchor.x + 1);
  const y0 = downward ? Math.min(y, anchor.y - 1) : anchor.y, y1 = downward ? anchor.y : Math.max(y, anchor.y + 1);
  return { ...im, crop: [x0, y0, x1 - x0, y1 - y0] };
}

/** Applies an affine [a, b, c, d, e, f] about `origin`. An image can't be slanted,
 *  so only the size and angle of the result are kept, with its bottom edge's direction. */
export function transformImage(im: LayerImage, affine: number[], origin: Point): LayerImage {
  const [a, b, c, d, e, f] = affine;
  const map = (p: Point): Point => {
    const x = p.x - origin.x, y = p.y - origin.y;
    return { x: origin.x + a * x + c * y + e, y: origin.y + b * x + d * y + f };
  };
  const zero = map({ x: im.x, y: im.y });
  const axis = (p: Point) => {
    const q = map(toCanvas(im, p));
    return { x: q.x - zero.x, y: q.y - zero.y };
  };
  const u = axis({ x: 1, y: 0 }), v = axis({ x: 0, y: 1 });
  const scaleX = Math.hypot(u.x, u.y);
  if (scaleX < 1e-6) return im;
  const scaleY = (u.x * v.y - u.y * v.x) / scaleX;
  if (Math.abs(scaleY) < 1e-6) return im;
  const angle = Math.round((Math.atan2(u.y, u.x) * 180) / Math.PI * 100) / 100;
  return { ...im, x: zero.x, y: zero.y, scaleX, scaleY, angle };
}

/** The box around the shown part, for the transform panel's origin points. */
export function imageBounds(im: LayerImage, crop: Crop): { minX: number; minY: number; maxX: number; maxY: number } {
  const c = corners(im, crop);
  return { minX: Math.min(...c.map((p) => p.x)), minY: Math.min(...c.map((p) => p.y)), maxX: Math.max(...c.map((p) => p.x)), maxY: Math.max(...c.map((p) => p.y)) };
}
