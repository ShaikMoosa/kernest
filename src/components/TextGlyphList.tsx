import { useEffect, useMemo, useState } from "react";
import { backend, type GlyphSummary } from "../lib/backend";
import { t } from "../lib/i18n";
import { SearchIcon } from "./Icons";

interface Props {
  masterId: string;
  version: number;
  /** The glyph under the cursor, highlighted in the list. */
  current?: string;
  /** Adds the glyph to the end of the text. */
  onPick: (glyph: GlyphSummary) => void;
  /** The row's tooltip; the Text tab adds the glyph, the editor opens it. */
  title?: (name: string) => string;
}

/** The Text tab's left panel: every glyph, whether it is drawn, and a way to put it in the text. */
export function TextGlyphList({ masterId, version, current, onPick, title }: Props) {
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let live = true;
    // Reading the whole font is slow in a big one: wait for a run of edits to pause.
    const later = setTimeout(() => { backend.fontView(masterId).then((view) => { if (live) setGlyphs(view.glyphs); }, () => {}); }, 400);
    return () => { live = false; clearTimeout(later); };
  }, [masterId, version]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? glyphs.filter((g) => g.name.toLowerCase().includes(q) || g.character === query.trim()) : glyphs;
  }, [glyphs, query]);
  return (
    <aside className="text-glyphs" aria-label={t("Glyphs")}>
      <label className="search">
        <SearchIcon />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Find a glyph")} aria-label={t("Find a glyph")} />
      </label>
      {shown.length === 0 && glyphs.length > 0 && <div className="empty"><p className="k-caption muted">{t("No glyph is called that.")}</p><button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery("")}>{t("Clear search")}</button></div>}
      <ul>
        {shown.map((g) => (
          <li key={g.name}>
            <button type="button" className={`list-item${g.name === current ? " is-selected" : ""}`} title={title ? title(g.name) : t("Add {glyph} to the text", { glyph: g.name })} onClick={() => onPick(g)}>
              <span className="text-glyphs-char" aria-hidden="true">{g.character?.trim() || "·"}</span>
              <span className="text-glyphs-name">{g.name}</span>
              <span className="list-meta">{g.svg ? t("drawn") : t("empty")}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
