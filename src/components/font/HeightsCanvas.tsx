// The big drawing of a master's heights, with lines you can drag (SMO-537).
import { useRef, useState } from "react";
import type { GlyphSummary } from "../../lib/backend";
import { t } from "../../lib/i18n";

export interface HeightLine {
  key: string;
  label: string;
  value: number;
  /** A descender stays below the baseline, the other heights above it. */
  min?: number;
  max?: number;
  /** The baseline is where everything is measured from, so it stays put. */
  fixed?: boolean;
}

const WIDTH = 830;
const HEIGHT = 410;
const PAD = 30;
const STEP: Partial<Record<string, number>> = { ArrowUp: 1, ArrowDown: -1 };

export function HeightsCanvas({ lines, glyphs, onCommit }: {
  lines: HeightLine[];
  /** Letters drawn between the lines, to see what they measure. */
  glyphs: GlyphSummary[];
  onCommit: (key: string, value: number) => Promise<unknown>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ key: string; value: number } | null>(null);
  // The scale follows the saved values only, so the drawing holds still while dragging.
  const top = Math.max(0, ...lines.map((l) => l.value));
  const bottom = Math.min(0, ...lines.map((l) => l.value));
  const span = (top - bottom) * 1.1 || 1;
  const scale = (HEIGHT - PAD * 2) / span;
  const head = top + (top - bottom) * 0.05;
  const y = (v: number) => PAD + (head - v) * scale;
  const shown = lines.map((l) => (draft?.key === l.key ? { ...l, value: draft.value } : l));

  const clamp = (line: HeightLine, v: number) => Math.round(Math.min(line.max ?? Infinity, Math.max(line.min ?? -Infinity, v)));
  const save = (line: HeightLine) => {
    if (draft?.key !== line.key) return;
    if (draft.value === line.value) return setDraft(null);
    onCommit(line.key, draft.value).finally(() => setDraft(null));
  };
  const drag = (line: HeightLine, clientY: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect?.height) return;
    const at = Math.min(HEIGHT, Math.max(0, ((clientY - rect.top) / rect.height) * HEIGHT));
    setDraft({ key: line.key, value: clamp(line, head - (at - PAD) / scale) });
  };

  // Names of lines that sit close together are pushed apart.
  const sorted = Array.from(shown);
  sorted.sort((a, b) => b.value - a.value);
  const textY = new Map<string, number>();
  let last = -Infinity;
  for (const l of sorted) { last = Math.max(y(l.value) + 4, last + 14); textY.set(l.key, last); }

  // The letters stand side by side, in the middle of the lines.
  const total = glyphs.reduce((sum, g) => sum + g.width * scale + 10, -10);
  const start = Math.max(120, 435 - total / 2);
  const letters = glyphs.map((g, i) => ({ ...g, at: start + glyphs.slice(0, i).reduce((sum, before) => sum + before.width * scale + 10, 0) }));
  return (
    <div className="fm-canvas" ref={box} dir="ltr">
      <span className="sr-only">{shown.map((l) => `${l.label} ${l.value}`).join(", ")}</span>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
        {letters.map((g) => <path key={g.name} className="fm-letter" d={g.svg} transform={`translate(${g.at} ${y(0)}) scale(${scale} ${-scale})`} />)}
        {shown.map((l) => (
          <g key={l.key}>
            <line className="fm-line" x1={110} x2={760} y1={y(l.value)} y2={y(l.value)} />
            {/* A long name is narrowed, so it doesn't run into its line. */}
            <text className="heights-label" x={8} y={textY.get(l.key)} textLength={l.label.length > 15 ? 98 : undefined} lengthAdjust="spacingAndGlyphs">{l.label}</text>
            <text className="fm-value" x={776} y={textY.get(l.key)}>{`\u2066${l.value}\u2069`}</text>
          </g>
        ))}
      </svg>
      {lines.filter((l) => !l.fixed).map((line) => {
        const value = draft?.key === line.key ? draft.value : line.value;
        return (
          <button key={line.key} type="button" className="fm-handle" style={{ left: `${(760 / WIDTH) * 100}%`, top: `${(y(value) / HEIGHT) * 100}%` }}
            aria-label={t("{name}: {value}. Drag, or use the arrow keys.", { name: line.label, value })}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDraft({ key: line.key, value: line.value }); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(line, e.clientY); }}
            onPointerUp={() => save(line)} onPointerCancel={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") return setDraft(null);
              const step = STEP[e.key];
              if (!step) return;
              e.preventDefault();
              setDraft({ key: line.key, value: clamp(line, value + step * (e.shiftKey ? 10 : 1)) });
            }}
            onKeyUp={(e) => { if (STEP[e.key]) save(line); }} />
        );
      })}
    </div>
  );
}
