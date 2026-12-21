// SMO-487 · Where a scroll bar's thumb sits over an endless canvas.

/** The thumb along a view `len` pixels long, for content from `from` to `to`
 *  (screen pixels). The bar covers the content and whatever of the empty canvas
 *  is in view; null when the content fits, so there is nothing to scroll. */
export function scrollThumb(len: number, from: number, to: number): { at: number; size: number; span: number } | null {
  const lo = Math.min(0, from), hi = Math.max(len, to), span = hi - lo;
  if (len <= 0 || span <= len + 0.5) return null;
  return { at: -lo / span, size: len / span, span };
}

/** The box around some screen points: everything the bars have to reach. */
export function boundsOf(points: { x: number; y: number }[]): { left: number; right: number; top: number; bottom: number } {
  const out = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const p of points) {
    out.left = Math.min(out.left, p.x);
    out.right = Math.max(out.right, p.x);
    out.top = Math.min(out.top, p.y);
    out.bottom = Math.max(out.bottom, p.y);
  }
  return out;
}
