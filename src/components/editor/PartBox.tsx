import { useState } from "react";
import { BOX_PAD, HANDLES, handlePoint, padded, resizeFor } from "../../lib/shapeBox";
import { partBox, scaledPart, type Comp, type Pt, type View } from "./shared";
import { AnchorMark } from "./parts";

/**
 * The picked part's box, whose eight handles scale it (Shift keeps its shape, Alt
 * scales about its middle), and the anchor it sits on.
 */
export function PartBox({ comp, view, toScreen, toWorld, world, handles, onResize }: {
  comp: Comp;
  view: View;
  toScreen: (x: number, y: number) => Pt;
  toWorld: (sx: number, sy: number) => Pt;
  /** The canvas's font-units transform. */
  world: string;
  /** False for a locked part or glyph, or another tool. */
  handles: boolean;
  onResize: (transform: number[]) => void;
}) {
  const [drag, setDrag] = useState<{ handle: number; origin: Pt; sx: number; sy: number } | null>(null);
  const box = partBox(comp);
  if (!box) return null;
  const around = padded(box, BOX_PAD / view.s);
  const top = toScreen(around.minX, around.maxY), low = toScreen(around.maxX, around.minY);
  const sits = comp.sitsOn;
  const at = sits && toScreen(sits[1] + comp.dx, sits[2] + comp.dy);
  const end = () => {
    if (!drag) return;
    setDrag(null);
    const { origin, sx, sy } = drag;
    if ((sx === 1 && sy === 1) || Math.abs(sx) < 0.01 || Math.abs(sy) < 0.01) return;
    onResize(scaledPart(comp, origin, sx, sy));
  };
  return (
    <g className="shape-box part-box">
      {drag && (
        <g transform={world} pointerEvents="none">
          <g transform={`translate(${drag.origin.x} ${drag.origin.y}) scale(${drag.sx} ${drag.sy}) translate(${comp.dx - drag.origin.x} ${comp.dy - drag.origin.y})`}>
            <path d={comp.svg} className="part-preview" vectorEffect="non-scaling-stroke" />
          </g>
        </g>
      )}
      <rect x={top.x} y={top.y} width={low.x - top.x} height={low.y - top.y} pointerEvents="none" />
      {handles && HANDLES.map((_, i) => {
        const p = toScreen(handlePoint(around, i).x, handlePoint(around, i).y);
        return (
          <rect key={i} className="shape-handle" x={p.x - 4} y={p.y - 4} width={8} height={8}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ handle: i, origin: { x: 0, y: 0 }, sx: 1, sy: 1 });
            }}
            onPointerMove={(e) => {
              if (drag?.handle !== i) return;
              e.stopPropagation();
              const svg = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
              const to = toWorld(e.clientX - svg.left, e.clientY - svg.top);
              // The handle stands off the part, so the drag is measured on the padded box.
              setDrag({ handle: i, ...resizeFor(around, i, to, e.shiftKey, e.altKey) });
            }}
            onPointerUp={(e) => { e.stopPropagation(); end(); }}
            onPointerCancel={() => setDrag(null)} />
        );
      })}
      {sits && at && (
        <g pointerEvents="none">
          <AnchorMark at={at} shape="line" className="anchor-mark is-selected" />
          <text x={at.x} y={at.y + 30} textAnchor="middle" className="anchor-label">{sits[0]}</text>
        </g>
      )}
    </g>
  );
}
