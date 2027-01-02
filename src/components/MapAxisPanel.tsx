import { useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Axis } from "../lib/backend";
import { userToDesign } from "../lib/axisMap";
import { t } from "../lib/i18n";
import { NumberField } from "./editor/MastersPoints";

/** The curve's drawing box. */
const W = 260, H = 120, PAD = 8;

/** The curve's points; one not bent yet is straight through From, Normal and To. */
function curveOf(a: Axis): [number, number][] {
  if (a.map?.length) return a.map;
  const straight: [number, number][] = [[a.min, a.min], [a.default, a.default], [a.max, a.max]];
  // Normal is often From or To, and a point can't be written twice.
  return straight.filter((p, i) => i === 0 || p[0] !== straight[i - 1][0]);
}

/** `next` with its curve fitted to its range. An end that is cut off stops where
 *  the old curve crossed the new limit, so the values left keep their meaning. An
 *  end that is moved out carries on one design unit per user unit, not flat. */
function fitToRange(old: Axis, next: Axis): Axis {
  const map = old.map;
  if (!map?.length) return next;
  const [first, last] = [map[0], map[map.length - 1]];
  const fitted = map.filter(([u]) => u >= next.min && u <= next.max);
  if (first[0] < next.min && fitted[0]?.[0] !== next.min) fitted.unshift([next.min, userToDesign(old, next.min)]);
  if (last[0] > next.max && fitted[fitted.length - 1]?.[0] !== next.max) fitted.push([next.max, userToDesign(old, next.max)]);
  if (first[0] === old.min && next.min < old.min) fitted.unshift([next.min, first[1] - (old.min - next.min)]);
  if (last[0] === old.max && next.max > old.max) fitted.push([next.max, last[1] + (next.max - old.max)]);
  return { ...next, map: fitted };
}

/**
 * Masters › Map, right: one axis: its range, the curve from the values people choose
 * to the design values drawn, its named steps, and whether apps list it.
 */
export function MapAxisPanel({ axis, onSave, onExpert }: {
  axis: Axis;
  /** Saves a change to the axis as it is by then, after any still being saved;
   *  rejects when the font refuses it. */
  onSave: (edit: (now: Axis) => Axis) => Promise<unknown>;
  /** Font settings, for the tag, STAT details and every point of the mapping. */
  onExpert: () => void;
}) {
  /** The design value being dragged, before it is saved. */
  const [drag, setDrag] = useState<number | null>(null);
  const span = axis.max - axis.min;
  // The one point dragged here: halfway, or past the default when that is halfway.
  const halfway = (axis.min + axis.max) / 2;
  const at = Math.round(Math.abs(halfway - axis.default) < span / 100 ? (axis.default + axis.max) / 2 : halfway);
  const pts = curveOf(axis);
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
  const save = (patch: Partial<Axis>) => onSave((now) => ({ ...now, ...patch }));
  const setRange = (patch: Pick<Partial<Axis>, "min" | "default" | "max">) => onSave((now) => fitToRange(now, { ...now, ...patch }));
  const commit = (d: number) => {
    if (d === userToDesign(axis, at)) return setDrag(null);
    onSave((now) => {
      const rest = curveOf(now);
      return { ...now, map: [...rest.filter((p) => p[0] < at), [at, d], ...rest.filter((p) => p[0] > at)] };
    }).catch(() => {}).finally(() => setDrag((now) => (now === d ? null : now)));
  };
  const labels = axis.labels ?? [];
  const setLabels = (change: (now: typeof labels) => typeof labels) => onSave((a) => {
    const next = change(a.labels ?? []);
    return { ...a, labels: next.length ? next : undefined };
  });
  const setLabel = (i: number, patch: Partial<(typeof labels)[number]>) => setLabels((now) => now.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  return (
    <aside className="compare-panel map-panel" aria-label={axis.name}>
      <header className="compare-panel-head">
        <strong><bdi>{axis.name}</bdi></strong>
        <span className="muted">{t("axis")}</span>
      </header>
      <section>
        <h3 className="k-label">{t("Range")}</h3>
        <div className="map-range">
          <NumberField label={t("From")} name={t("Minimum")} value={axis.min} disabled={false} onSave={(min) => setRange({ min })} />
          <NumberField label={t("Normal")} name={t("Default")} value={axis.default} disabled={false} onSave={(d) => setRange({ default: d })} />
          <NumberField label={t("To")} name={t("Maximum")} value={axis.max} disabled={false} onSave={(max) => setRange({ max })} />
        </div>
      </section>
      <section>
        <h3 className="k-label">{t("How it feels")}</h3>
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG drawing can't be a fieldset */}
        <svg className="map-curve" direction="ltr" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t("{name} curve", { name: axis.name })}
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.querySelector<SVGElement>(".map-curve-handle")?.focus(); setDrag(fromPointer(e)); }}
          onPointerMove={(e) => { if (drag !== null && e.buttons) setDrag(fromPointer(e)); }}
          onPointerUp={() => { if (drag !== null) commit(drag); }} onPointerCancel={() => setDrag(null)}>
          <path d={`M${PAD} ${H - PAD}H${W - PAD}V${PAD}`} className="map-curve-frame" />
          <path d={shown.map(([u, d], i) => `${i ? "L" : "M"}${x(u)} ${y(d)}`).join("")} className="map-curve-line" />
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a handle inside an SVG drawing can't be an input */}
          <circle cx={x(at)} cy={y(value)} r={6} className="map-curve-handle" tabIndex={0} role="slider" aria-label={t("Design value at {n}", { n: at })} aria-orientation="vertical" aria-valuemin={low} aria-valuemax={high} aria-valuenow={value}
            onKeyDown={(e) => {
              const by = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
              if (!by) return;
              e.preventDefault();
              setDrag(clamp(value + by * (e.shiftKey ? 10 : 1)));
            }}
            onKeyUp={(e) => { if (e.key.startsWith("Arrow") && drag !== null) commit(drag); }} />
        </svg>
        <p className="k-caption muted">{t("Drag the curve so steps between weights look even.")}</p>
      </section>
      <section>
        <h3 className="k-label">{t("Named steps")}</h3>
        {labels.map((l, i) => (
          <div key={i} className="map-step">
            <input key={l.name} className="metric-input text-field" aria-label={t("Value name")} defaultValue={l.name}
              onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== l.name) setLabel(i, { name }).catch(() => {}); else e.target.value = l.name; }}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            <NumberField label="" name={t("Value of {name}", { name: l.name })} value={l.value} disabled={false} onSave={(v) => setLabel(i, { value: v })} />
            <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: l.name })} title={t("Remove value")}
              onClick={(e) => { if (e.detail < 2) setLabels((now) => now.filter((_, j) => j !== i)).catch(() => {}); }}>×</button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary btn-sm"
          onClick={() => setLabels((now) => [...now, { name: t("Step {n}", { n: now.length + 1 }), value: axis.default }]).catch(() => {})}>{t("+ Step")}</button>
      </section>
      <section>
        <label className="switch-row map-hide">
          <span>{t("Hide from users")}</span>
          <input type="checkbox" role="switch" className="switch" aria-checked={!!axis.hidden} checked={!!axis.hidden} onChange={(e) => save({ hidden: e.target.checked || undefined }).catch(() => {})} />
        </label>
      </section>
      <section>
        <button type="button" className="map-expert" onClick={onExpert}>
          <span aria-hidden="true">›</span>
          <strong>{t("Expert")}</strong>
          <span className="k-caption muted">{t("tag {tag}, STAT, mapping", { tag: axis.tag })}</span>
        </button>
      </section>
    </aside>
  );
}
