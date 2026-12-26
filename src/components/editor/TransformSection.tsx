import { ORIGIN_LABELS } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";

interface Props {
  transformOpen: boolean;
  setTransformOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onError: (e: unknown) => void;
  tf: { sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean; origin: number; from: number | null; allMasters: boolean; };
  applyTransform: (patch: Partial<{ sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean; origin: number; from: number | null; allMasters: boolean; }>) => void;
  setTf: React.Dispatch<React.SetStateAction<{ sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean; origin: number; from: number | null; allMasters: boolean; }>>;
  lastTf: { sx?: number | undefined; sy?: number | undefined; rot?: number | undefined; kx?: number | undefined; ky?: number | undefined; } | null;
  editingBackground: boolean;
}

export function TransformSection({
  transformOpen,
  setTransformOpen,
  onError,
  tf,
  applyTransform,
  setTf,
  lastTf,
  editingBackground,
}: Props) {
  return (
    <div className="transform-panel">
      <button type="button" className="transform-head" aria-expanded={transformOpen} onClick={() => setTransformOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Transform")}
      </button>
      {transformOpen && (
        <div className="transform-body">
          <MetricField onInvalid={onError} decimals label={t("Scale X %")} value={tf.sx} onCommit={(v) => applyTransform({ sx: v })} />
          <MetricField onInvalid={onError} decimals label={t("Scale Y %")} value={tf.sy} onCommit={(v) => applyTransform({ sy: v })} />
          <MetricField onInvalid={onError} decimals label={t("Rotate °")} value={tf.rot} onCommit={(v) => applyTransform({ rot: v })} />
          <MetricField onInvalid={onError} decimals label={t("Skew X °")} value={tf.kx} onCommit={(v) => applyTransform({ kx: v })} />
          <MetricField onInvalid={onError} decimals label={t("Skew Y °")} value={tf.ky} onCommit={(v) => applyTransform({ ky: v })} />
          <button type="button" className="align-toggle is-manual"
            title={t("Mirror horizontally (flip left to right)")} aria-label={t("Mirror horizontally")}
            onClick={() => applyTransform({ mh: true })}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 3v18" strokeDasharray="2 2" /><path d="M8 8l-4 4 4 4" /><path d="M16 8l4 4-4 4" /></svg>
          </button>
          <button type="button" className="align-toggle is-manual"
            title={t("Mirror vertically (flip top to bottom)")} aria-label={t("Mirror vertically")}
            onClick={() => applyTransform({ mv: true })}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 12h18" strokeDasharray="2 2" /><path d="M8 8l4-4 4 4" /><path d="M8 16l4 4 4-4" /></svg>
          </button>
          <fieldset className="origin-picker" aria-label={t("Transform origin")}>
            {ORIGIN_LABELS.map((label, i) => (
              <button key={label} type="button" aria-pressed={tf.from === null && tf.origin === i} className={`origin-dot${tf.from === null && tf.origin === i ? " is-active" : ""}`}
                title={t(label)} aria-label={t(label)} onClick={() => setTf({ ...tf, origin: i, from: null })} />
            ))}
          </fieldset>
          <label className="info-field">
            <span className="k-caption muted">{t("Or from")}</span>
            <select className="select" aria-label={t("Transform from")} value={tf.from ?? ""} onChange={(e) => setTf({ ...tf, from: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">{t("The box point above")}</option>
              <option value="9">{t("Baseline")}</option>
              <option value="10">{t("Half x-height")}</option>
              <option value="11">{t("x-height")}</option>
              <option value="12">{t("Half cap height")}</option>
              <option value="13">{t("Cap height")}</option>
              <option value="14">{t("The tool's centre")}</option>
            </select>
          </label>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!lastTf} title={t("Apply the last scale, rotation or slant the other way")}
            onClick={() => lastTf && applyTransform({ sx: 10000 / (lastTf.sx || 100), sy: 10000 / (lastTf.sy || 100), rot: -(lastTf.rot ?? 0), kx: -(lastTf.kx ?? 0), ky: -(lastTf.ky ?? 0) })}>{t("Reverse")}</button>
          <label className="check-row" title={t("Apply the transform to this layer in every master")}>
            <input type="checkbox" checked={tf.allMasters} disabled={editingBackground} onChange={(e) => setTf({ ...tf, allMasters: e.target.checked })} />
            <span className="k-body">{t("All masters")}</span>
          </label>
        </div>
      )}
    </div>
  );
}
