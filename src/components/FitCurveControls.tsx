import { t } from "../lib/i18n";
import { setFitRange, type FitRange } from "../lib/fitRange";
import { tensionPresets, tensionStep, type FitAction } from "../lib/fitTension";

const clampPercent = (v: number) => Math.max(1, Math.min(150, Math.round(v) || 1));

/** The Fit Curve controls (SMO-48, SMO-482), shared by the Edit View and Font View palettes. */
export function FitCurveControls({ range, fromFont, disabled, selected, onApply, children }: {
  range: FitRange;
  /** The range comes from the font's `Fit Curve Panel Settings` parameter. */
  fromFont: boolean;
  disabled: boolean;
  /** The selection's tension when it is the same everywhere, to mark its button. */
  selected?: number | null;
  onApply: (action: FitAction) => void;
  children?: React.ReactNode;
}) {
  const step = tensionStep(range.min, range.max);
  return (
    <div className="transform-body fit-curve-body">
      <label className="metric-field">
        <span className="k-caption muted">{t("From")}</span>
        <input className="metric-input" type="number" min={1} max={150} value={range.min} disabled={fromFont} aria-label={t("Lowest tension (%)")}
          onChange={(e) => setFitRange({ ...range, min: clampPercent(Number(e.target.value)) })} />
      </label>
      <label className="metric-field">
        <span className="k-caption muted">{t("To")}</span>
        <input className="metric-input" type="number" min={1} max={150} value={range.max} disabled={fromFont} aria-label={t("Highest tension (%)")}
          onChange={(e) => setFitRange({ ...range, max: clampPercent(Number(e.target.value)) })} />
      </label>
      {fromFont && <p className="k-caption muted fit-curve-status">{t("Set by the font's Fit Curve Panel Settings parameter.")}</p>}
      <fieldset className="fit-curve-grid" aria-label={t("Curve tension presets")}>
        {tensionPresets(range.min, range.max).map((n, i) => {
          const title = `${t("Set the handles to {n}% of the way to where they would meet", { n })} (Ctrl+Alt+${i + 1})`;
          return (
            <button key={i} type="button" className={`btn btn-secondary btn-sm${selected === n ? " is-selected" : ""}`} disabled={disabled}
              title={title} aria-label={title} onClick={() => onApply({ kind: "tension", percent: n })}>{i + 1}</button>
          );
        })}
      </fieldset>
      <div className="fit-curve-adjust">
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("Shorten the handles")} aria-label={t("Shorten the handles")}
          onClick={() => onApply({ kind: "step", delta: -step })}>−</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("Lengthen the handles")} aria-label={t("Lengthen the handles")}
          onClick={() => onApply({ kind: "step", delta: step })}>+</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("Make the two handles of each segment equally full")}
          onClick={() => onApply({ kind: "balance" })}>{t("Balance handles")}</button>
      </div>
      {children}
    </div>
  );
}
