import { backend, type PathPart, type LayerView } from "../../lib/backend";
import { CloseIcon } from "../Icons";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";

interface Props {
  partsOpen: boolean;
  setPartsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  layer: LayerView;
  editingBackground: boolean;
  strokeCall: (run: () => Promise<LayerView>) => Promise<void>;
  glyph: string;
  masterId: string;
  glyphs: { name: string; width: number; script?: string | undefined; }[];
  onError: (e: unknown) => void;
}

export function PartsSection({
  partsOpen,
  setPartsOpen,
  layer,
  editingBackground,
  strokeCall,
  glyph,
  masterId,
  glyphs,
  onError,
}: Props) {
  return (
    <div className="transform-panel parts-panel">
      <button type="button" className="transform-head" aria-expanded={partsOpen} onClick={() => setPartsOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Corner components")}
        <span className="k-caption muted">{(layer.parts ?? []).length}</span>
      </button>
      {partsOpen && (
        <div className="transform-body stroke-body">
          {(layer.parts ?? []).map((pt, i) => {
            const disabled = editingBackground || layer.glyphLocked;
            const put = (patch: Partial<PathPart>) => strokeCall(() => backend.setPathPart(glyph, masterId, i, { ...pt, ...patch }));
            const prefix = pt.kind === "corner" ? "_corner" : pt.kind === "cap" ? "_cap" : "_segment";
            const scale = pt.scale ?? [1, 1];
            return (
              <div key={i} className="part-row">
                <div className="part-head">
                  <span className="k-caption muted">{pt.kind === "corner" ? t("Corner") : pt.kind === "cap" ? t("Cap") : t("Segment")} · {pt.crossing ? t("extra point") : t("point {n}", { n: pt.node + 1 })}</span>
                  <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: pt.glyph })} title={t("Remove")} disabled={disabled}
                    onClick={() => strokeCall(() => backend.setPathPart(glyph, masterId, i, null))}><CloseIcon size={14} /></button>
                </div>
                <select className="select" value={pt.glyph} disabled={disabled} aria-label={t("Glyph")} onChange={(e) => put({ glyph: e.target.value })}>
                  {[...new Set([pt.glyph, ...glyphs.map((g) => g.name).filter((n) => n.startsWith(prefix))])].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <div className="part-scale">
                  <MetricField onInvalid={onError} decimals label={t("Width %")} value={Math.abs(scale[0]) * 100} disabled={disabled} onCommit={(v) => put({ scale: [Math.sign(scale[0] || 1) * v / 100, scale[1]] })} />
                  <MetricField onInvalid={onError} decimals label={t("Height %")} value={scale[1] * 100} disabled={disabled} onCommit={(v) => put({ scale: [scale[0], v / 100] })} />
                </div>
                {pt.kind === "corner" && (
                  <fieldset className="segmented stroke-seg" aria-label={t("Alignment")}>
                    {([["out", "◁", t("Align to the outgoing stroke")], ["in", "▷", t("Align to the incoming stroke")], ["middle", "◁▷", t("Align halfway between the strokes")]] as const).map(([v, label, title]) => (
                      <button key={v} type="button" aria-pressed={(pt.align ?? "out") === v} title={title} aria-label={title} disabled={disabled}
                        className={`segment${(pt.align ?? "out") === v ? " is-selected" : ""}`} onClick={() => put({ align: v })}>{label}</button>
                    ))}
                    <button type="button" className="segment" title={t("Flip the corner")} aria-label={t("Flip the corner")} disabled={disabled}
                      onClick={() => put({ scale: [-scale[0], scale[1]] })}>⇋</button>
                  </fieldset>
                )}
                {pt.kind === "cap" && (
                  <label className="check-row">
                    <input type="checkbox" checked={!!pt.fit} disabled={disabled} onChange={(e) => put({ fit: e.target.checked })} />
                    <span className="k-body">{t("Fit to stroke width")}</span>
                  </label>
                )}
              </div>
            );
          })}
          <div className="hints-add">
            <button type="button" className="btn btn-secondary btn-sm" disabled={editingBackground || layer.glyphLocked}
              title={t("Turn every corner, cap and segment component of this glyph into outline, in all masters")}
              onClick={() => strokeCall(() => backend.decomposeParts(glyph, masterId))}>{t("Decompose")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
