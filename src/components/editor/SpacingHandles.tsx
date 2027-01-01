// The two sidebearing lines, with a circle to drag each and their numbers.
import { useRef, useState } from "react";
import { dragSide } from "../../lib/spacingHandles";
import { t } from "../../lib/i18n";

interface Props {
  view: { s: number; ox: number; oy: number };
  width: number;
  lsb: number | null;
  rsb: number | null;
  /** The slant as x per unit of height, about half the x-height. */
  lean: number;
  xHeight: number;
  capHeight: number;
  /** The circles and numbers; without it the lines alone. */
  handles: boolean;
  onChange: (change: { lsb?: number; width: number }) => void;
}

const chip = (x: number, y: number, text: string, anchor: "start" | "middle" | "end") => {
  const w = text.length * 7 + 14;
  const left = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
  return (
    <g className="spacing-chip">
      <rect x={left} y={y - 10} width={w} height={20} rx={4} />
      <text x={left + w / 2} y={y + 4} textAnchor="middle">{text}</text>
    </g>
  );
};

export function SpacingHandles({ view, width, lsb, rsb, lean, xHeight, capHeight, handles, onChange }: Props) {
  const [drag, setDrag] = useState<{ side: "left" | "right"; dx: number } | null>(null);
  const from = useRef(0);
  const m = { lsb, rsb, width };
  const next = drag ? dragSide(drag.side, drag.dx, m) : null;
  const grew = next ? next.width - Math.round(width) : 0;
  // While it is dragged the left line moves out; on release the outline moves instead.
  const leftAt = drag?.side === "left" ? -grew : 0;
  const rightAt = drag?.side === "right" ? width + grew : width;
  const x = (units: number, sy: number) => view.ox + (units + lean * ((view.oy - sy) / view.s - xHeight / 2)) * view.s;
  const top = view.oy - capHeight * view.s - 29, bottom = view.oy + 30, at = view.oy + 43;
  const show = (v: number | null) => (v === null ? "–" : String(Math.round(v)));
  const side = (name: "left" | "right", units: number) => (
    <g key={name}>
      <line className="spacing-line" x1={x(units, top)} y1={top} x2={x(units, bottom)} y2={bottom} />
      {handles && <circle className="spacing-handle" cx={x(units, at)} cy={at} r={7}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = e.clientX;
          setDrag({ side: name, dx: 0 });
        }}
        onPointerMove={(e) => { if (drag?.side === name) setDrag({ side: name, dx: (e.clientX - from.current) / view.s }); }}
        onPointerUp={() => {
          if (drag && grew) onChange(dragSide(drag.side, drag.dx, m));
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}>
        <title>{name === "left" ? t("Drag to change the left sidebearing") : t("Drag to change the right sidebearing")}</title>
      </circle>}
    </g>
  );
  return (
    <g className="spacing-handles">
      {side("left", leftAt)}
      {side("right", rightAt)}
      {handles && <>
        {chip(x(leftAt, at) + 16, at, show(next?.lsb ?? lsb), "start")}
        {chip((x(leftAt, at) + x(rightAt, at)) / 2, at, t("{n} wide", { n: Math.round(next?.width ?? width) }), "middle")}
        {chip(x(rightAt, at) - 16, at, show(rsb), "end")}
      </>}
    </g>
  );
}
