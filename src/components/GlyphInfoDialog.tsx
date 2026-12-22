import { useEffect, useState } from "react";
import { backend, type GlyphInfoRow } from "../lib/backend";
import { CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

/** Window › Glyph Info: search the glyph database and add what the font lacks (SMO-491). */
export function GlyphInfoDialog({ onAdd, onClose }: { onAdd: (name: string) => Promise<unknown>; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<GlyphInfoRow[]>([]);
  const [added, setAdded] = useState(0);

  useEffect(() => {
    let cancelled = false;
    backend.searchGlyphInfo(query).then((r) => { if (!cancelled) setRows(r); }, () => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, [query, added]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="scrim" role="presentation">
      <dialog open className="dialog compare-dialog dialog-native" aria-modal="true" aria-labelledby="glyph-info-title">
        <header className="dialog-header">
          <h2 id="glyph-info-title" className="k-subtitle">{t("Glyph Info")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <input className="text-input" type="search" value={query} aria-label={t("Search glyphs")}
            placeholder={t("Name, character, U+0041, category or script")} onChange={(e) => setQuery(e.target.value)} />
          <table className="fi-table cmp-table">
            <thead>
              <tr><th>{t("Character")}</th><th>{t("Name")}</th><th>{t("Unicode")}</th><th>{t("Category")}</th><th>{t("Script")}</th><th>{t("Font")}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.unicode}>
                  <td dir="auto">{String.fromCodePoint(r.unicode)}</td>
                  <td>{r.name}</td>
                  <td className="num">U+{r.unicode.toString(16).toUpperCase().padStart(4, "0")}</td>
                  <td>{t(r.category)}</td>
                  <td>{t(r.script)}</td>
                  <td>
                    {r.inFont
                      ? <span className="k-caption muted">{t("In font")}</span>
                      : <button type="button" className="btn btn-link btn-sm" onClick={() => onAdd(String.fromCodePoint(r.unicode)).then(() => setAdded((n) => n + 1))}>{t("Add to Font")}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="k-caption muted">{t("Nothing matches the filters.")}</p>}
        </div>
      </dialog>
    </div>
  );
}
