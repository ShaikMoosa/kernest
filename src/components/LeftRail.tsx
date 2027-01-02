// A narrow window folds the left panel into these three buttons (shown under 1200 px by CSS).
import { t } from "../lib/i18n";

/** The left panel's tab to open; the tab that is already open closes it. */
export function openDrawer(part: "layers" | "glyphs" | "parts") {
  window.dispatchEvent(new CustomEvent("kernest:drawer", { detail: part }));
}

const PARTS = [["layers", "Layers"], ["glyphs", "Glyphs"], ["parts", "Parts"]] as const;

export function LeftRail({ children }: { children?: React.ReactNode }) {
  return (
    <nav className="left-rail" aria-label={t("Left panel")}>
      {PARTS.map(([part, label]) => (
        <button key={part} type="button" className="btn btn-secondary btn-sm" onClick={() => openDrawer(part)}>{t(label)}</button>
      ))}
      {children}
    </nav>
  );
}
