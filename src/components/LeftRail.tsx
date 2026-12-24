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

export function LeftRail({ parts, onHelp }: { parts: (keyof typeof PARTS)[]; onHelp?: () => void }) {
  return (
    <nav className="left-rail" aria-label={t("Left panel")}>
      <button type="button" className="icon-btn rail-main" aria-label={t("Left panel")} title={t("Left panel")} onClick={() => openDrawer()}>≡</button>
      {parts.map((id) => (
        <button key={id} type="button" className="icon-btn" aria-label={t(PARTS[id].label)} title={t(PARTS[id].label)} onClick={() => openDrawer(PARTS[id].selector)}>{PARTS[id].mark}</button>
      ))}
      {onHelp && <button type="button" className="icon-btn" aria-label={t("Help and shortcuts")} title={t("Help and shortcuts")} onClick={onHelp}>?</button>}
    </nav>
  );
}
