import { useState } from "react";
import type { Paint } from "../lib/backend";
import { t } from "../lib/i18n";

type Point = [number, number];
type Knob = { id: "start" | "end" | "center" | "radius"; at: Point; label: string };

function knobs(paint: Paint): Knob[] {
  if (paint.type === "linear") {
    return [{ id: "start", at: paint.start, label: t("Gradient start") }, { id: "end", at: paint.end, label: t("Gradient end") }];
  }
  if (paint.type === "radial") {
    return [
      { id: "center", at: paint.center, label: t("Gradient centre") },
      { id: "radius", at: [paint.center[0] + paint.radius, paint.center[1]], label: t("Gradient radius") },
    ];
  }
  return [];
}

/** The paint with one knob moved to `to` (font units). */
function moved(paint: Paint, id: Knob["id"], to: Point): Paint {
  if (paint.type === "linear") {
    const next = id === "start" ? { ...paint, start: to } : { ...paint, end: to };
    // A line needs two different ends.
    return next.start[0] === next.end[0] && next.start[1] === next.end[1] ? paint : next;
  }
  if (paint.type !== "radial") return paint;
  if (id === "radius") return { ...paint, radius: Math.max(1, Math.round(Math.hypot(to[0] - paint.center[0], to[1] - paint.center[1]))) };
  // The focus, when it differs from the centre, moves with it.
  const dx = to[0] - paint.center[0], dy = to[1] - paint.center[1];
  return { ...paint, center: to, focus: paint.focus ? [paint.focus[0] + dx, paint.focus[1] + dy] : paint.focus };
}

/**
 * Edit View's handles for the edited colour layer's gradient: the two ends of a linear
 * gradient, or a radial one's centre and radius. Drawn in screen units.
 */
export function GradientKnobs({ paint, colours, toScreen, toWorld, onPreview, onCommit }: {
  paint: Paint;
  /** The palette, so each knob shows the colour at its end. */
  colours: string[];
  toScreen: (x: number, y: number) => { x: number; y: number };
  toWorld: (sx: number, sy: number) => { x: number; y: number };
  /** The paint as it is being dragged; `null` when the drag ends. */
  onPreview: (paint: Paint | null) => void;
  onCommit: (paint: Paint) => void;
}) {
  const [drag, setDrag] = useState<{ id: Knob["id"]; paint: Paint } | null>(null);
  const shown = drag?.paint ?? paint;
  const list = knobs(shown);
  if (list.length === 0) return null;
  const screen = list.map((k) => toScreen(k.at[0], k.at[1]));
  const end = () => {
    if (!drag) return;
    setDrag(null);
    onPreview(null);
    if (JSON.stringify(drag.paint) !== JSON.stringify(paint)) onCommit(drag.paint);
  };
  return (
    <g className="gradient-knobs">
      <line className="gradient-line" x1={screen[0].x} y1={screen[0].y} x2={screen[1].x} y2={screen[1].y} />
      {list.map((k, i) => (
        <circle key={k.id} className={`gradient-knob is-${k.id}`} cx={screen[i].x} cy={screen[i].y} r={6}
          style={shown.type !== "solid" && shown.stops.length ? { fill: colours[shown.stops[i === 0 ? 0 : shown.stops.length - 1].color] } : undefined}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ id: k.id, paint });
          }}
          onPointerMove={(e) => {
            if (drag?.id !== k.id) return;
            e.stopPropagation();
            const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
            const p = toWorld(e.clientX - box.left, e.clientY - box.top);
            const next = moved(drag.paint, k.id, [Math.round(p.x), Math.round(p.y)]);
            setDrag({ id: k.id, paint: next });
            onPreview(next);
          }}
          onPointerUp={(e) => { e.stopPropagation(); end(); }}
          onPointerCancel={end}>
          <title>{k.label}</title>
        </circle>
      ))}
    </g>
  );
}
