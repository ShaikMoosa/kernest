import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { backend, type GlyphSummary } from "../lib/backend";
import { t } from "../lib/i18n";
import { rowWindow } from "../lib/rowWindow";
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
  /** Shown between the search field and the list. */
  heading?: string;
}

/** The Text tab's left panel: every glyph, whether it is drawn, and a way to put it in the text. */
export function TextGlyphList({ masterId, version, current, onPick, title, heading }: Props) {
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Only the list on screen: every tab keeps its own.
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f" || !field.current?.offsetParent) return;
      e.preventDefault();
      field.current.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    let live = true;
    // Reading the whole font is slow in a big one: wait for a run of edits to pause.
    const later = setTimeout(() => { backend.fontView(masterId).then((view) => { if (live) setGlyphs(view.glyphs); }, () => {}); }, 400);
    return () => { live = false; clearTimeout(later); };
  }, [masterId, version]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return glyphs;
    // Every word must be in the name; a character or its code point also finds it.
    const words = q.split(/\s+/);
    const code = q.replace(/^u\+/, "");
    return glyphs.filter((g) => words.every((w) => g.name.toLowerCase().includes(w)) || g.character === query.trim() || g.unicode?.toLowerCase() === code);
  }, [glyphs, query]);
  // Only the rows on screen are drawn: thousands of them slow every drag on the canvas.
  const list = useRef<HTMLUListElement>(null);
  const [box, setBox] = useState({ top: 0, height: 0, row: 32 });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const row = el.querySelector<HTMLElement>("li[aria-posinset]")?.offsetHeight;
    setBox((b) => {
      // A list in a hidden tab measures nothing.
      const next = { top: el.scrollTop, height: el.clientHeight, row: row || b.row };
      return next.top === b.top && next.height === b.height && next.row === b.row ? b : next;
    });
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [measure]);
  // The first rows to arrive give the height of one.
  useLayoutEffect(measure, [measure, shown.length]);
  const { first, last } = rowWindow(shown.length, box.row, box.top, box.height);
  return (
    <aside className="text-glyphs" aria-label={t("Glyphs")}>
      <label className="search">
        <SearchIcon />
        <input ref={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Find a glyph")} aria-label={t("Find a glyph")} title={t("Ctrl+F · Enter takes the first match")}
          onKeyDown={(e) => { if (e.key === "Enter" && shown.length) onPick(shown[0]); }} />
      </label>
      {heading && <h3 className="inspector-title">{heading}</h3>}
      {shown.length === 0 && glyphs.length > 0 && <div className="empty"><p className="k-caption muted">{t("No glyph is called that.")}</p><button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery("")}>{t("Clear search")}</button></div>}
      <ul ref={list} onScroll={measure}>
        {first > 0 && <li aria-hidden="true" style={{ height: first * box.row }} />}
        {shown.slice(first, last).map((g, i) => (
          <li key={g.name} aria-posinset={first + i + 1} aria-setsize={shown.length}>
            <button type="button" className={`list-item${g.name === current ? " is-selected" : ""}`} title={title ? title(g.name) : t("Add {glyph} to the text", { glyph: g.name })} onClick={() => onPick(g)}>
              <span className="text-glyphs-char" aria-hidden="true">{g.character?.trim() || "·"}</span>
              <span className="text-glyphs-name">{g.name}</span>
              <span className="list-meta">{g.svg ? t("drawn") : t("empty")}</span>
            </button>
          </li>
        ))}
        {last < shown.length && <li aria-hidden="true" style={{ height: (shown.length - last) * box.row }} />}
      </ul>
    </aside>
  );
}
