import { type LayerView, type MetricName } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";

interface Props {
  onError: (e: unknown) => void;
  layer: LayerView;
  editingBackground: boolean;
  setMetric: (metric: MetricName, value: number) => void;
  syncMetrics: () => void;
  setMetricsKey: (metric: MetricName, key: string | null) => void;
  /** "Same as" and "Centre", shown when nothing is selected. */
  actions?: { partner: string | null; disabled: boolean; sameAs: (glyph: string) => void; centre: () => void };
}

export function SpacingSection({
  onError,
  layer,
  editingBackground,
  setMetric,
  syncMetrics,
  setMetricsKey,
  actions,
}: Props) {
  return (
    <section className="inspector-section" aria-label={t("Spacing")}>
      <h3 className="inspector-title">{t("Spacing")}</h3>
      <div className="inspector-fields is-shape">
      <MetricField onInvalid={onError} label={t("Left")} short={t("L")} value={layer.lsb} disabled={layer.lsb === null || editingBackground} onCommit={(v) => setMetric("lsb", v)} metricKey={editingBackground ? undefined : layer.metricsKeys?.left} stale={layer.metricsOutOfSync?.includes("lsb")} onSync={syncMetrics} onKey={(k) => setMetricsKey("lsb", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
      <MetricField onInvalid={onError} label={t("Width")} short={t("W")} value={layer.width} onCommit={(v) => setMetric("width", v)} metricKey={layer.metricsKeys?.width} stale={layer.metricsOutOfSync?.includes("width")} onSync={syncMetrics} onKey={(k) => setMetricsKey("width", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
      <MetricField onInvalid={onError} label={t("Right")} short={t("R")} value={layer.rsb} disabled={layer.rsb === null || editingBackground} onCommit={(v) => setMetric("rsb", v)} metricKey={editingBackground ? undefined : layer.metricsKeys?.right} stale={layer.metricsOutOfSync?.includes("rsb")} onSync={syncMetrics} onKey={(k) => setMetricsKey("rsb", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
      </div>
      {actions && (
        <div className="spacing-actions">
          {actions.partner && <button type="button" className="btn btn-secondary btn-sm" disabled={actions.disabled} title={t("Give this glyph the left and right spacing of {name}", { name: actions.partner })} onClick={() => actions.sameAs(actions.partner!)}>{t("Same as {glyphs}", { glyphs: actions.partner })}</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={actions.disabled} title={t("Make the left and right spacing equal, keeping each width")} onClick={actions.centre}>{t("Centre")}</button>
        </div>
      )}
    </section>
  );
}
