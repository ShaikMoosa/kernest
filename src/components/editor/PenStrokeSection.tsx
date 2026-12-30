import { t } from "../../lib/i18n";
import { type StrokeCap } from "../../lib/outline";
import { type PenStroke } from "../../lib/penStroke";
import { MetricField } from "../MetricField";
import { strokeCaps } from "./StrokeSection";

/** Stroke settings for the paths the pen is about to draw. */
export function PenStrokeSection({ value, onChange, onError }: { value: PenStroke; onChange: (next: PenStroke) => void; onError: (e: unknown) => void }) {
  const put = (patch: Partial<PenStroke>) => onChange({ ...value, ...patch });
  const size = (key: "width" | "height") => (v: number) => { if (v > 0) put({ [key]: v }); };
  const caps = strokeCaps();
  const cap = (key: "startCap" | "endCap", label: string) => (
    <>
      <span className="k-caption muted">{label}</span>
      <select className="select" value={value[key]} aria-label={label} onChange={(e) => put({ [key]: e.target.value as StrokeCap })}>
        {caps.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </>
  );
  return (
    <section className="transform-panel stroke-panel pen-stroke" aria-label={t("Pen stroke")}>
      <label className="check-row">
        <input type="checkbox" checked={value.on} onChange={(e) => put({ on: e.target.checked })} />
        <span className="k-body">{t("Draw new paths with a stroke")}</span>
      </label>
      {value.on && (
        <div className="transform-body stroke-body">
          <MetricField onInvalid={onError} decimals label={t("Width")} value={value.width} onCommit={size("width")} />
          <MetricField onInvalid={onError} decimals label={t("Height")} value={value.height ?? value.width}
            title={t("How thick level strokes are; the width is how thick upright ones are")} onCommit={size("height")} />
          {value.height !== undefined && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => put({ height: undefined })}>{t("Height same as width")}</button>
          )}
          <span className="k-caption muted">{t("Join")}</span>
          <fieldset className="segmented stroke-seg" aria-label={t("Join")}>
            {([["miter", t("Miter")], ["round", t("Round")], ["bevel", t("Bevel")]] as const).map(([v, text]) => (
              <button key={v} type="button" aria-pressed={value.join === v} className={`segment${value.join === v ? " is-selected" : ""}`} onClick={() => put({ join: v })}>{text}</button>
            ))}
          </fieldset>
          {cap("startCap", t("Start cap"))}
          {cap("endCap", t("End cap"))}
        </div>
      )}
    </section>
  );
}
