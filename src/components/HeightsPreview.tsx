import { useRef, useState } from "react";
import type { Metrics } from "../lib/backend";
import { t } from "../lib/i18n";
import { moveHeight, type Height } from "../lib/newFontHeights";

/** "Hno" on the font's heights, each of which can be dragged or moved with the arrow keys. */
export function HeightsPreview({ metrics, onChange }: { metrics: Metrics; onChange: (next: Metrics) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // The scale holds still while a line is dragged, or it would move from under the pointer.
  const [held, setHeld] = useState<{ top: number; bottom: number } | null>(null);
  const high = Math.max(metrics.ascender, metrics.capHeight, metrics.xHeight, 1);
  const low = Math.min(metrics.descender, 0);
  const pad = (high - low) * 0.12;
  const { top, bottom } = held ?? { top: high + pad, bottom: low - pad };
  const span = top - bottom;
  const percent = (v: number) => ((top - v) / span) * 100;

  const lines: { id: Height | "baseline"; label: string; value: number }[] = [
    { id: "ascender", label: t("Ascender"), value: metrics.ascender },
    { id: "capHeight", label: t("Cap height"), value: metrics.capHeight },
    { id: "xHeight", label: t("x-height"), value: metrics.xHeight },
    { id: "baseline", label: t("Baseline"), value: 0 },
    { id: "descender", label: t("Descender"), value: metrics.descender },
  ];

  const cap = Math.max(metrics.capHeight, 1);
  const x = Math.max(metrics.xHeight, 1);
  const stem = cap * 0.1;
  const width = span * 2;
  const start = width / 2 - cap * 1.05;
  const n = start + cap * 0.85;
  const o = n + cap * 0.6;

  return (
    <div ref={box} className="heights-preview" role="group" aria-label={t("Preview")}>
      <svg viewBox={`0 ${-top} ${width} ${span}`} aria-hidden="true">
        <g transform="scale(1 -1)" fill="none" stroke="currentColor" strokeWidth={stem}>
          <path d={`M${start} 0V${cap}M${start + cap * 0.6} 0V${cap}M${start} ${cap / 2}H${start + cap * 0.6}`} />
          <path d={`M${n} 0V${x}M${n} ${x * 0.7}Q${n + cap * 0.06} ${x - stem / 2} ${n + cap * 0.22} ${x - stem / 2}Q${n + cap * 0.42} ${x - stem / 2} ${n + cap * 0.42} ${x * 0.62}V0`} />
          <ellipse cx={o + cap * 0.3} cy={x / 2} rx={cap * 0.28} ry={Math.max(x / 2 - stem / 2, 1)} />
        </g>
      </svg>
      {lines.map((line, i) => {
        // A name that would print over the one above it moves along its line.
        const crowded = lines.slice(0, i).filter((l) => Math.abs(percent(l.value) - percent(line.value)) < 6).length;
        const id = line.id;
        return (
          <div key={id} className={`heights-preview-line is-${id}`} style={{ top: `${percent(line.value)}%` }}>
            <span style={{ marginInlineStart: crowded * 112 }} aria-hidden="true">{line.label} <bdi>{id === "baseline" ? "" : line.value}</bdi></span>
            {id !== "baseline" && <button type="button" role="slider" aria-orientation="vertical" aria-label={line.label} aria-valuenow={line.value}
              onKeyDown={(e) => {
                const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0);
                if (!step) return;
                e.preventDefault();
                onChange(moveHeight(metrics, id, line.value + step));
              }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); setHeld({ top, bottom }); }}
              onPointerMove={(e) => {
                const rect = box.current?.getBoundingClientRect();
                if (!held || !rect || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                onChange(moveHeight(metrics, id, held.top - ((e.clientY - rect.top) / rect.height) * (held.top - held.bottom)));
              }}
              onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)} />}
          </div>
        );
      })}
    </div>
  );
}
