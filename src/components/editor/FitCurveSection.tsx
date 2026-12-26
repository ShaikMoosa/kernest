import { type LayerView, type PaletteInfo } from "../../lib/backend";
import { type EditPath } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { currentTension, type FitAction } from "../../lib/fitTension";
import { FitCurveControls } from "../FitCurveControls";
import type { FitRange } from "../../lib/fitRange";

interface Props {
  fitOpen: boolean;
  setFitOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paths: EditPath[];
  selection: Set<string>;
  fitRange: FitRange;
  paletteInfo: PaletteInfo | null;
  layer: LayerView;
  applyFit: (action: FitAction) => boolean;
}

export function FitCurveSection({
  fitOpen,
  setFitOpen,
  paths,
  selection,
  fitRange,
  paletteInfo,
  layer,
  applyFit,
}: Props) {
  return (
    <div className="transform-panel fit-curve-panel">
      <button type="button" className="transform-head" aria-expanded={fitOpen} onClick={() => setFitOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Fit Curve")}
      </button>
      {fitOpen && (() => {
        const now = currentTension(paths, selection);
        let status = t("Select curve segments to set how full they are.");
        if (now) status = now.mixed ? t("Selection: mixed, about {n}%", { n: now.percent }) : t("Selection: {n}%", { n: now.percent });
        return (
          <FitCurveControls range={fitRange} fromFont={!!paletteInfo?.fitRange} disabled={layer.glyphLocked || !now}
            selected={now && !now.mixed ? now.percent : null} onApply={applyFit}>
            <output className="k-caption muted fit-curve-status">{status}</output>
          </FitCurveControls>
        );
      })()}
    </div>
  );
}
