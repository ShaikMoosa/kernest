import { useEffect, useState } from "react";
import { backend, errorMessage, type GlyphDataFile } from "../lib/backend";
import { t, tn } from "../lib/i18n";

/**
 * Settings › Glyph Data (SMO-57, Handbook 5.4.1): the custom GlyphData*.xml files read
 * for the open font, what each contributed or why it was skipped, and Reload.
 */
export function GlyphDataSettings({ onReloaded }: { onReloaded?: () => void }) {
  const [files, setFiles] = useState<GlyphDataFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    backend.glyphDataFiles().then(
      (f) => { if (live) setFiles(f); },
      (e) => { if (live) setError(errorMessage(e)); },
    );
    return () => { live = false; };
  }, []);

  async function reload() {
    setBusy(true);
    setError(null);
    try {
      setFiles(await backend.reloadGlyphData());
      onReloaded?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glyph-data-settings">
      <p className="k-body">
        {t("Files named GlyphData….xml, in Glyphs' format, change the names, Unicode values, categories, scripts and production names Kernest gives glyphs. Kernest reads them from its data folder and from the folder the font is in; the font's folder wins. A glyph's own Glyph Properties still win over both.")}
      </p>
      {files === null && !error && <p className="k-caption muted">{t("Loading…")}</p>}
      {files !== null && files.length === 0 && (
        <p className="k-caption muted">{t("No glyph data files were found for the open font.")}</p>
      )}
      {files !== null && files.length > 0 && (
        <ul className="list glyph-data-files">
          {files.map((f) => {
            // The file name on its own line; the folder below, cut from its start so
            // the part that tells folders apart stays visible.
            const name = f.path.split(/[\\/]/).pop() ?? f.path;
            const folder = f.path.slice(0, f.path.length - name.length);
            return (
            <li key={f.path} className="glyph-data-file">
              <span className="k-body glyph-data-name">{name}</span>
              <span className="k-caption muted glyph-data-path" title={f.path}><bdi>{folder}</bdi></span>
              {f.error
                ? <span className="k-caption notice-danger-text">{t("Skipped: {reason}", { reason: f.error })}</span>
                : <span className="k-caption muted">{tn(f.entries, "{n} glyph", "{n} glyphs")}</span>}
            </li>
            );
          })}
        </ul>
      )}
      {error && <p className="notice notice-danger k-label" role="alert">{error}</p>}
      <div className="glyph-data-actions">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => { reload().catch(() => {}); }}>
          {t("Reload Glyph Data")}
        </button>
      </div>
    </div>
  );
}
