import { useEffect } from "react";
import { CloseIcon } from "./Icons";
import { t, translateMessage } from "../lib/i18n";

/** Notes that report what an import brought over rather than what it left out (SMO-66);
 * they match the start of the messages in kernest-import (compiled.rs, feadecompile.rs). */
const BROUGHT_OVER = [
  "Feature code was decompiled from GSUB",
  "PostScript hints were imported",
  "The font's blue zones became",
  "This collection holds",
  "Composite glyphs kept as components",
  "The font's TrueType hinting",
  "Propagate Anchors was turned off",
];
const isBroughtOver = (note: string) => BROUGHT_OVER.some((p) => note.startsWith(p))
  // Glyphs given standard names on import (SMO-69).
  || / got standard names? \(/.test(note);

/** Shown after an import or open that left something out, so nothing disappears silently.
 * `inPlace`: the file itself is the document, so Save writes to it. */
export function ImportNotesDialog({ source, familyName, warnings, inPlace, onClose }: { source: string; familyName: string; warnings: string[]; inPlace?: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => (e.key === "Escape" || e.key === "Enter") && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const file = source.split(/[\\/]/).pop() ?? source;
  const kept = warnings.filter(isBroughtOver);
  const lost = warnings.filter((w) => !isBroughtOver(w));
  return (
    <div className="scrim" role="presentation">
      <div className="dialog import-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <header className="dialog-header">
          <h2 id="import-title" className="k-subtitle">{inPlace ? t("Opened {name}", { name: familyName }) : t("Imported {name}", { name: familyName })}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <p className="k-body">
            {inPlace
              ? t("{file} opened, but not everything in it could be brought over:", { file })
              : kept.length > 0
                ? t("{file} was converted to a Kernest font. Here’s what was brought over and what wasn’t:", { file })
                : t("{file} was converted to a Kernest font. A few things couldn’t be brought over:", { file })}
          </p>
          {kept.map((w) => <p key={w} className="notice notice-success k-label">✓ {translateMessage(w)}</p>)}
          {lost.map((w) => <p key={w} className="notice notice-warning k-label">⚠ {translateMessage(w)}</p>)}
          <p className="k-caption muted">
            {inPlace
              ? t("Save writes your changes back to {file}. To leave it untouched, use Save As to keep this font as a .kernest font.", { file })
              : t("The original file is unchanged. Use Save As to keep this font as a .kernest font.")}
          </p>
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>{t("OK")}</button>
        </footer>
      </div>
    </div>
  );
}
