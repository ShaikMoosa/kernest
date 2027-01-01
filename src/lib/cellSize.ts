/** The Glyphs grid's cell width in pixels, and its Size slider (0–100). The
 *  default sits in the middle of the slider, so each half has its own scale. */

export const MIN_CELL = 64;
export const DEFAULT_CELL = 100;
export const MAX_CELL = 256;

export function sliderToSize(at: number): number {
  return Math.round(at <= 50 ? MIN_CELL + ((DEFAULT_CELL - MIN_CELL) * at) / 50 : DEFAULT_CELL + ((MAX_CELL - DEFAULT_CELL) * (at - 50)) / 50);
}

export function sizeToSlider(size: number): number {
  return Math.round(size <= DEFAULT_CELL ? ((size - MIN_CELL) / (DEFAULT_CELL - MIN_CELL)) * 50 : 50 + ((size - DEFAULT_CELL) / (MAX_CELL - DEFAULT_CELL)) * 50);
}
