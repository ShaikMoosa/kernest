import { useRef } from "react";
import { scrollThumb } from "../lib/scrollBars";

/** SMO-487 · The canvas' scroll bars, on its right and bottom edges. `box` is the
 *  glyph with its margin in screen pixels; `onScroll` moves the view by that much. */
export function CanvasScrollBars({ width, height, box, onScroll }: {
  width: number;
  height: number;
  box: { left: number; right: number; top: number; bottom: number };
  onScroll: (dx: number, dy: number) => void;
}) {
  const drag = useRef<{ at: number; per: number } | null>(null);
  const bar = (axis: "x" | "y") => {
    const x = axis === "x";
    const len = x ? width : height;
    const thumb = scrollThumb(len, x ? box.left : box.top, x ? box.right : box.bottom);
    if (!thumb) return null;
    return (
      <div className={`canvas-scroll is-${axis}`}>
        <div className="canvas-thumb" aria-hidden="true"
          style={x ? { left: `${thumb.at * 100}%`, width: `${thumb.size * 100}%` } : { top: `${thumb.at * 100}%`, height: `${thumb.size * 100}%` }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            // Content pixels per pixel of the track, fixed for the whole drag.
            const track = e.currentTarget.parentElement!.getBoundingClientRect();
            drag.current = { at: x ? e.clientX : e.clientY, per: thumb.span / Math.max(1, x ? track.width : track.height) };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const now = x ? e.clientX : e.clientY;
            const move = (d.at - now) * d.per;
            d.at = now;
            onScroll(x ? move : 0, x ? 0 : move);
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }} />
      </div>
    );
  };
  return <>{bar("x")}{bar("y")}</>;
}
