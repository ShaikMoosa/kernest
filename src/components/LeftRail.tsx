// A narrow window folds the left panel into this rail (shown under 1200 px by CSS).
import { t } from "../lib/i18n";

/** Opens or closes the left panel's drawer; with a part, opens it there. */
export function openDrawer(part?: string) {
  window.dispatchEvent(new CustomEvent("kernest:drawer", { detail: part }));
}

const PARTS = {
  glyphs: { label: "Glyphs", mark: "G", selector: ".text-glyphs" },
  layers: { label: "Layers", mark: "▤", selector: ".layers-panel" },
  shapes: { label: "Shapes", mark: "◇", selector: ".shapes-panel" },
} as const;

export function LeftRail({ onHelp }: { onHelp?: () => void }) {
  return (
    <nav className="left-rail" aria-label={t("Left panel")}>
      <button type="button" className="icon-btn rail-main" aria-label={t("Left panel")} title={t("Left panel")} onClick={() => openDrawer()}>≡</button>
      {Object.values(PARTS).map(({ label, mark, selector }) => (
        <button key={selector} type="button" className="icon-btn" aria-label={t(label)} title={t(label)} onClick={() => openDrawer(selector)}>{mark}</button>
      ))}
      {onHelp && <button type="button" className="icon-btn" aria-label={t("Help and shortcuts")} title={t("Help and shortcuts")} onClick={onHelp}>?</button>}
    </nav>
  );
}
