import { type LayerView } from "../../lib/backend";
import { t } from "../../lib/i18n";

interface Props {
  layer: LayerView;
  addAnchorAt: (x: number, y: number) => void;
  anchors: { name: string; x: number; y: number; }[];
  resetAnchors: () => void;
  setAnchorSel: React.Dispatch<React.SetStateAction<Set<string>>>;
}

export function AnchorsSection({
  layer,
  addAnchorAt,
  anchors,
  resetAnchors,
  setAnchorSel,
}: Props) {
  return (
    <section className="inspector-section" aria-label={t("Anchors")}>
      <div className="row">
        <h3 className="inspector-title">{t("Anchors")}</h3>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t("Add Anchor")} title={t("Add Anchor")} disabled={layer.glyphLocked}
          onClick={() => addAnchorAt(layer.width / 2, anchors.some((a) => a.name === "top") ? 0 : layer.metrics.capHeight)}>+</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={layer.glyphLocked} title={t("Replace the anchors with the ones suggested for this glyph, in every master")} onClick={resetAnchors}>{t("Reset")}</button>
      </div>
      {anchors.length === 0 ? <p className="k-caption muted">{t("No anchors. Right-click the canvas to add one.")}</p> : (
        <div className="inspector-chips">
          {anchors.map((a) => <button key={a.name} type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorSel(new Set([a.name]))}>{a.name}</button>)}
        </div>
      )}
    </section>
  );
}
