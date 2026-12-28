import { useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Axis } from "../lib/backend";
import { userToDesign } from "../lib/axisMap";
import { t } from "../lib/i18n";
import { NumberField } from "./editor/MastersPoints";

/** The curve's drawing box. */
const W = 260, H = 120, PAD = 8;

/**
 * Masters › Map, right: one axis: its range, the curve from the values people choose
 * to the design values drawn, its named steps, and whether apps list it.
 */
export function MapAxisPanel({ axis, busy, onSave, onExpert }: {
  axis: Axis;
  busy: boolean;
  /** Saves the axis; rejects when the font refuses it. */
  onSave: (next: Axis) => Promise<unknown>;
  /** Font settings, for the tag, STAT details and every point of the mapping. */
  onExpert: () => void;
}) {
  /** The design value being dragged, before it is saved. */
  const [drag, setDrag] = useState<number | null>(null);
  const span = axis.max - axis.min;
  // The one point dragged here: halfway, or past the default when that is halfway.
  const halfway = (axis.min + axis.max) / 2;
  const at = Math.round(Math.abs(halfway - axis.default) < span / 100 ? (axis.default + axis.max) / 2 : halfway);
  const pts: [number, number][] = axis.map?.length ? axis.map : [[axis.min, axis.min], [axis.default, axis.default], [axis.max, axis.max]];
  // The curve stays rising: the point is held between its neighbours.
  const below = pts.filter((p) => p[0] < at), above = pts.filter((p) => p[0] > at);
  const low = below.length ? below[below.length - 1][1] : userToDesign(axis, axis.min);
  const high = above.length ? above[0][1] : userToDesign(axis, axis.max);
  const value = drag ?? userToDesign(axis, at);
  const shown: [number, number][] = [...below, [at, value], ...above];
  const dlow = userToDesign(axis, axis.min), dhigh = userToDesign(axis, axis.max);
  const x = (u: number) => PAD + (span ? (u - axis.min) / span : 0) * (W - 2 * PAD);
  const y = (d: number) => H - PAD - (dhigh > dlow ? (d - dlow) / (dhigh - dlow) : 0) * (H - 2 * PAD);
  const clamp = (d: number) => Math.round(Math.min(high, Math.max(low, d)) * 100) / 100;
  const fromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const share = 1 - ((e.clientY - box.top) * (H / box.height) - PAD) / (H - 2 * PAD);
    return clamp(dlow + share * (dhigh - dlow));
  };
  const save = (patch: Partial<Axis>) => onSave({ ...axis, ...patch });
  const commit = (d: number) => {
    if (d === userToDesign(axis, at)) return setDrag(null);
    save({ map: [...below, [at, d], ...above] }).finally(() => setDrag(null));
  };
  const labels = axis.labels ?? [];
  const setLabels = (next: typeof labels) => save({ labels: next.length ? next : undefined });

  return (
    <aside className="compare-panel map-panel" aria-label={axis.name}>
      <header className="compare-panel-head">
        <strong><bdi>{axis.name}</bdi></strong>
        <span className="muted">{t("axis")}</span>
      </header>
      <section>
        <h3 className="k-label">{t("Range")}</h3>
        <div className="map-range">
          <NumberField label={t("From")} name={t("Minimum")} value={axis.min} disabled={busy} onSave={(min) => save({ min })} />
          <NumberField label={t("Normal")} name={t("Default")} value={axis.default} disabled={busy} onSave={(d) => save({ default: d })} />
          <NumberField label={t("To")} name={t("Maximum")} value={axis.max} disabled={busy} onSave={(max) => save({ max })} />
        </div>
      </section>
      <section>
        <h3 className="k-label">{t("How it feels")}</h3>
        <svg className="map-curve" direction="ltr" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("{name} curve", { name: axis.name })}
          onPointerDown={(e) => { if (busy) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag(fromPointer(e)); }}
          onPointerMove={(e) => { if (drag !== null && e.buttons) setDrag(fromPointer(e)); }}
          onPointerUp={() => { if (drag !== null) commit(drag); }} onPointerCancel={() => setDrag(null)}>
          <path d={`M${PAD} ${H - PAD}H${W - PAD}V${PAD}`} className="map-curve-frame" />
          <path d={shown.map(([u, d], i) => `${i ? "L" : "M"}${x(u)} ${y(d)}`).join("")} className="map-curve-line" />
          <circle cx={x(at)} cy={y(value)} r={6} className="map-curve-handle" />
        </svg>
        <input type="range" className="map-curve-slider" aria-label={t("Design value at {n}", { n: at })} min={low} max={high} step={1} value={value} disabled={busy}
          onChange={(e) => setDrag(clamp(Number(e.target.value)))} onPointerUp={(e) => commit(clamp(Number(e.currentTarget.value)))}
          onKeyUp={(e) => commit(clamp(Number(e.currentTarget.value)))} />
        <p className="k-caption muted">{t("Drag the curve so steps between weights look even.")}</p>
      </section>
      <section>
        <h3 className="k-label">{t("Named steps")}</h3>
        {labels.map((l, i) => (
          <div key={i} className="map-step">
            <input key={l.name} className="metric-input text-field" aria-label={t("Value name")} defaultValue={l.name} disabled={busy}
              onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== l.name) setLabels(labels.map((o, j) => (j === i ? { ...o, name } : o))).catch(() => {}); else e.target.value = l.name; }}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            <NumberField label="" name={t("Value of {name}", { name: l.name })} value={l.value} disabled={busy} onSave={(v) => setLabels(labels.map((o, j) => (j === i ? { ...o, value: v } : o)))} />
            <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: l.name })} title={t("Remove value")} disabled={busy}
              onClick={() => setLabels(labels.filter((_, j) => j !== i)).catch(() => {})}>×</button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
          onClick={() => setLabels([...labels, { name: t("Step {n}", { n: labels.length + 1 }), value: axis.default }]).catch(() => {})}>{t("+ Step")}</button>
      </section>
      <section>
        <label className="check-row map-hide">
          <span>{t("Hide from users")}</span>
          <input type="checkbox" role="switch" aria-checked={!!axis.hidden} checked={!!axis.hidden} disabled={busy} onChange={(e) => save({ hidden: e.target.checked || undefined }).catch(() => {})} />
        </label>
      </section>
      <section>
        <button type="button" className="btn btn-link btn-sm" onClick={onExpert}>{t("Expert: tag, STAT, mapping…")}</button>
      </section>
    </aside>
  );
}
