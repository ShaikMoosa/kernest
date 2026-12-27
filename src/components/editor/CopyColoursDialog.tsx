import { useEffect, useState } from "react";
import { CloseIcon } from "../Icons";
import { backend, errorMessage, type GlyphSummary } from "../../lib/backend";
import { focusOnMount } from "../../lib/focusOnMount";
import { t, tn } from "../../lib/i18n";

/** The most glyphs listed at once; typing narrows a large font down. */
const SHOWN = 300;

interface Props {
  glyph: string;
  masterId: string;
  onCancel: () => void;
  onCopy: (targets: string[]) => Promise<void>;
}

/** Which glyphs get this one's colours (SMO-538). */
export function CopyColoursDialog({ glyph, masterId, onCancel, onCopy }: Props) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  useEffect(() => {
    let live = true;
    backend.fontView(masterId).then((view) => { if (live) setGlyphs(view.glyphs); }, (e) => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [masterId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const q = query.trim();
  const found = glyphs.filter((g) => g.name !== glyph && g.name !== "space" && (!q || g.name.toLowerCase().includes(q.toLowerCase()) || g.character === q || g.category.toLowerCase() === q.toLowerCase()));
  const toggle = (name: string) => {
    const next = new Set(chosen);
    if (!next.delete(name)) next.add(name);
    setChosen(next);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCopy([...chosen]);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <div className="scrim" role="presentation">
      <dialog open className="dialog copy-colours dialog-native" aria-modal="true" aria-labelledby="copy-colours-title">
        <form onSubmit={submit}>
          <header className="dialog-header">
            <h2 id="copy-colours-title" className="k-subtitle">{t("Copy colours of {glyph}", { glyph })}</h2>
            <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
          </header>
          <div className="dialog-body">
            <input ref={focusOnMount} className="text-input" value={query} placeholder={t("Name, character or category")} aria-label={t("Name, character or category")} onChange={(e) => setQuery(e.target.value)} />
            <div className="row">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChosen(new Set([...chosen, ...found.map((g) => g.name)]))}>{t("Select all found")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!chosen.size} onClick={() => setChosen(new Set())}>{t("Clear")}</button>
            </div>
            <ul className="copy-colours-list">
              {found.slice(0, SHOWN).map((g) => (
                <li key={g.name}><label className="check-row"><input type="checkbox" checked={chosen.has(g.name)} onChange={() => toggle(g.name)} /><bdi>{g.name}</bdi></label></li>
              ))}
            </ul>
            {found.length > SHOWN && <p className="k-caption muted">{t("Only the first {n} are listed. Type to narrow the list.", { n: SHOWN })}</p>}
            <p className="k-caption muted">{t("Their colour layers take these colours. A glyph without any gets layers drawn from its own outline.")}</p>
            {error && <p className="notice notice-danger k-label">{error}</p>}
          </div>
          <footer className="dialog-footer">
            <span className="spacer" />
            <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !chosen.size}>{tn(chosen.size, "Copy to {n} glyph", "Copy to {n} glyphs")}</button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}
