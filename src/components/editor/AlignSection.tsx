import { type AlignOp, type LayerView } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { ALIGN_BUTTONS } from "../editor/shared";

interface Props {
  layer: LayerView;
  runAlign: (op: AlignOp) => void;
  showAlignGhost: (op: AlignOp | null) => void;
  alignTo: "selection" | "width" | "baseline" | "xHeight" | "capHeight" | "ascender" | "descender";
  setAlignTo: React.Dispatch<React.SetStateAction<"selection" | "width" | "baseline" | "xHeight" | "capHeight" | "ascender" | "descender">>;
  /** The drawn six alone, or what goes under "More"; all of it when left out. */
  part?: "align" | "rest";
}

export function AlignSection({
  layer,
  runAlign,
  showAlignGhost,
  alignTo,
  setAlignTo,
  part,
}: Props) {
  return (
    <section className={`inspector-section${part === "align" ? " align-drawn" : ""}`} aria-label={part === "rest" ? t("Distribute") : t("Align")}>
      {!part && <h3 className="inspector-title">{t("Align")}</h3>}
      {([["Align", 0, 6], ["Distribute", 6, 8]] as const).filter(([group]) => !part || (part === "align") === (group === "Align")).map(([group, from, to]) => (
        <fieldset key={group} className="inspector-buttons" aria-label={t(group)}>
          {group === "Distribute" && <span className="k-caption muted">{t(group)}</span>}
          {ALIGN_BUTTONS.slice(from, to).map(([op, label, icon]) => (
            <button key={op} type="button" className="icon-btn align-btn" title={t(label)} aria-label={t(label)} disabled={!!layer.glyphLocked}
              onClick={() => runAlign(op)} onPointerEnter={() => showAlignGhost(op)} onPointerLeave={() => showAlignGhost(null)}
              onFocus={() => showAlignGhost(op)} onBlur={() => showAlignGhost(null)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{icon}</svg>
            </button>
          ))}
        </fieldset>
      ))}
          {part !== "align" && <label className="align-to" title={t("Align to the selection's box, the glyph's width (left, centre, right) or a metric line (top, middle, bottom)")}>
            <span className="k-caption muted">{t("to")}</span>
            <select className="select" value={alignTo} aria-label={t("Align to")} onChange={(e) => setAlignTo(e.target.value as typeof alignTo)}>
              <option value="selection">{t("Selection")}</option>
              <option value="width">{t("Glyph width")}</option>
              <option value="baseline">{t("Baseline")}</option>
              <option value="xHeight">{t("x-height")}</option>
              <option value="capHeight">{t("Cap height")}</option>
              <option value="ascender">{t("Ascender")}</option>
              <option value="descender">{t("Descender")}</option>
            </select>
          </label>}
    </section>
  );
}
