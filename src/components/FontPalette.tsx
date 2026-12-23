import { useState } from "react";
import { t, tn } from "../lib/i18n";
import { mulAffine, ORIGIN_LABELS } from "../lib/outline";
import type { FitRange } from "../lib/fitRange";
import type { FitAction } from "../lib/fitTension";
import { FitCurveControls } from "./FitCurveControls";

type Metrics = { lsb?: number; rsb?: number; width?: number };

/** Scale, skew, rotate, mirror: the same order as Edit View's Transformations panel. */
export function paletteAffine(tf: { sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean }): number[] {
  const r = (tf.rot * Math.PI) / 180;
  const scale = [tf.sx / 100, 0, 0, tf.sy / 100, 0, 0];
  const skew = [1, Math.tan((tf.ky * Math.PI) / 180), Math.tan((tf.kx * Math.PI) / 180), 1, 0, 0];
  const rotate = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
  const mirror = [tf.mh ? -1 : 1, 0, 0, tf.mv ? -1 : 1, 0, 0];
  return mulAffine(mirror, mulAffine(rotate, mulAffine(skew, scale)));
}

/** A number field; empty means "leave as it is" for the metrics. */
function NumberField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label>
      <span className="k-caption muted">{label}</span>
      <input className="metric-input" type="number" value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

/**
 * Font View palette (SMO-58): Transformations and Metrics for every selected glyph,
 * each as one undoable step. A transformation turns each glyph around a point of its
 * own box; with several masters, "All masters" reaches every master layer.
 */
export function FontPalette({ count, masters, onTransform, onSetMetrics, fit }: {
  count: number;
  masters: number;
  onTransform: (affine: number[], origin: number, allMasters: boolean) => Promise<void>;
  onSetMetrics: (metrics: Metrics, allMasters: boolean) => Promise<void>;
  /** Fit Curve over every curve of the selected glyphs (SMO-482). */
  fit?: { range: FitRange; fromFont: boolean; run: (action: FitAction, allMasters: boolean) => void };
}) {
  const [fitOpen, setFitOpen] = useState(false);
  const [tfOpen, setTfOpen] = useState(true);
  const [mOpen, setMOpen] = useState(true);
  const [tf, setTf] = useState({ sx: "100", sy: "100", rot: "0", kx: "0", ky: "0", mh: false, mv: false, origin: 4 });
  const [metrics, setMetrics] = useState({ lsb: "", rsb: "", width: "" });
  const [allMasters, setAllMasters] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = masters > 1 && allMasters;
  const values = { sx: Number(tf.sx), sy: Number(tf.sy), rot: Number(tf.rot), kx: Number(tf.kx), ky: Number(tf.ky) };
  const valid = Object.values(values).every(Number.isFinite) && tf.sx.trim() !== "" && tf.sy.trim() !== "" && values.sx !== 0 && values.sy !== 0;
  const identity = values.sx === 100 && values.sy === 100 && values.rot === 0 && values.kx === 0 && values.ky === 0 && !tf.mh && !tf.mv;
  const m: Metrics = { lsb: num(metrics.lsb), rsb: num(metrics.rsb), width: num(metrics.width) };
  const mValid = Object.values(m).every((v) => v === undefined || Number.isFinite(v)) && (m.width === undefined || m.width >= 0);
  const mAny = Object.values(m).some((v) => v !== undefined);
  const run = (job: () => Promise<void>) => {
    setBusy(true);
    job().catch(() => {}).finally(() => setBusy(false));
  };
  const head = (open: boolean, toggle: () => void, label: string) => (
    <button type="button" className="transform-head" aria-expanded={open} onClick={toggle}>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      {label}
    </button>
  );
  return (
    <section className="font-palette" aria-label={t("Palette")}>
      <p className="k-caption muted font-palette-scope">{tn(count, "Applies to {n} selected glyph", "Applies to {n} selected glyphs")}</p>
      {masters > 1 && (
        <label className="check-row" title={t("Change every master of the selected glyphs, not only the current one")}>
          <input type="checkbox" checked={allMasters} onChange={(e) => setAllMasters(e.target.checked)} />
          <span className="k-body">{t("All masters")}</span>
        </label>
      )}
      <div className="transform-panel font-palette-panel">
        {head(tfOpen, () => setTfOpen((o) => !o), t("Transformations"))}
        {tfOpen && (
          <div className="font-palette-body">
            <div className="metric-row">
              <NumberField label={t("Scale X %")} value={tf.sx} onChange={(v) => setTf({ ...tf, sx: v })} />
              <NumberField label={t("Scale Y %")} value={tf.sy} onChange={(v) => setTf({ ...tf, sy: v })} />
              <NumberField label={t("Rotate °")} value={tf.rot} onChange={(v) => setTf({ ...tf, rot: v })} />
              <NumberField label={t("Skew X °")} value={tf.kx} onChange={(v) => setTf({ ...tf, kx: v })} />
              <NumberField label={t("Skew Y °")} value={tf.ky} onChange={(v) => setTf({ ...tf, ky: v })} />
            </div>
            <div className="row font-palette-row">
              <button type="button" className={`align-toggle${tf.mh ? " is-auto" : " is-manual"}`} aria-pressed={tf.mh}
                title={t("Mirror horizontally (flip left to right)")} aria-label={t("Mirror horizontally")}
                onClick={() => setTf({ ...tf, mh: !tf.mh })}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 3v18" strokeDasharray="2 2" /><path d="M8 8l-4 4 4 4" /><path d="M16 8l4 4-4 4" /></svg>
              </button>
              <button type="button" className={`align-toggle${tf.mv ? " is-auto" : " is-manual"}`} aria-pressed={tf.mv}
                title={t("Mirror vertically (flip top to bottom)")} aria-label={t("Mirror vertically")}
                onClick={() => setTf({ ...tf, mv: !tf.mv })}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 12h18" strokeDasharray="2 2" /><path d="M8 8l4-4 4 4" /><path d="M8 16l4 4 4-4" /></svg>
              </button>
              <fieldset className="origin-picker origin-fieldset" aria-label={t("Transform origin")} title={t("Each glyph turns around this point of its own box")}>
                {ORIGIN_LABELS.map((label, i) => (
                  <input key={label} type="radio" name="font-palette-origin" className="origin-radio" checked={tf.origin === i}
                    title={t(label)} aria-label={t(label)} onChange={() => setTf({ ...tf, origin: i })} />
                ))}
              </fieldset>
              <span className="spacer" />
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !valid || identity || count === 0}
                onClick={() => run(() => onTransform(paletteAffine({ ...values, mh: tf.mh, mv: tf.mv }), tf.origin, all))}>
                {t("Apply")}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="transform-panel font-palette-panel">
        {head(mOpen, () => setMOpen((o) => !o), t("Metrics"))}
        {mOpen && (
          <div className="font-palette-body">
            <div className="metric-row">
              <NumberField label={t("LSB")} value={metrics.lsb} placeholder={t("keep")} onChange={(v) => setMetrics({ ...metrics, lsb: v })} />
              <NumberField label={t("Width")} value={metrics.width} placeholder={t("keep")} onChange={(v) => setMetrics({ ...metrics, width: v })} />
              <NumberField label={t("RSB")} value={metrics.rsb} placeholder={t("keep")} onChange={(v) => setMetrics({ ...metrics, rsb: v })} />
            </div>
            <div className="row font-palette-row">
              <span className="k-caption muted">{t("Empty fields stay as they are.")}</span>
              <span className="spacer" />
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !mValid || !mAny || count === 0}
                onClick={() => run(() => onSetMetrics(m, all))}>
                {t("Apply")}
              </button>
            </div>
          </div>
        )}
      </div>
      {fit && (
        <div className="transform-panel font-palette-panel fit-curve-panel">
          {head(fitOpen, () => setFitOpen((o) => !o), t("Fit Curve"))}
          {fitOpen && (
            <FitCurveControls range={fit.range} fromFont={fit.fromFont} disabled={count === 0} onApply={(action) => fit.run(action, all)}>
              <p className="k-caption muted fit-curve-status">{t("Fits every curve of the selected glyphs.")}</p>
            </FitCurveControls>
          )}
        </div>
      )}
    </section>
  );
}
