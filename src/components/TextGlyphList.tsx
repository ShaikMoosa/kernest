import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { backend, type GlyphFilter, type GlyphSummary } from "../lib/backend";
import { lettersFirst } from "../lib/glyphOrder";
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
  /** Draw's Glyphs tab: a set to narrow to, and a grid or a list, drawn glyphs first. */
  browse?: boolean;
  /** Masters: the grid alone, in the font's own order. */
  plain?: boolean;
}

const VIEW_KEY = "kernest.drawGlyphsView";
const COLUMNS = 4;

/** The Text tab's left panel: every glyph, whether it is drawn, and a way to put it in the text. */
export function TextGlyphList({ masterId, version, current, onPick, title, browse, plain }: Props) {
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  const [filters, setFilters] = useState<GlyphFilter[]>([]);
  const [query, setQuery] = useState("");
  /** "" for all, "c:" and a category, or "f:" and a saved filter's name. */
  const [set, setSet] = useState("");
  const [found, setFound] = useState<ReadonlySet<string> | null>(null);
  const [view, setView] = useState(() => (localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid"));
  const grid = !!plain || (!!browse && view === "grid");
  const pickView = (next: "grid" | "list") => { setView(next); localStorage.setItem(VIEW_KEY, next); };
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
    const later = setTimeout(() => { backend.fontView(masterId).then((view) => { if (live) { setGlyphs(view.glyphs); setFilters(view.filters); } }, () => {}); }, 400);
    return () => { live = false; clearTimeout(later); };
  }, [masterId, version]);
  const filter = set.startsWith("f:") ? filters.find((x) => x.name === set.slice(2)) : undefined;
  useEffect(() => {
    if (!filter) return;
    let live = true;
    backend.evaluateFilter(filter).then((names) => { if (live) setFound(new Set(names)); }, () => { if (live) setFound(new Set()); });
    return () => { live = false; };
  }, [filter, glyphs]);
  const matched = filter ? found : null;
  const categories = useMemo(() => [...new Set(glyphs.map((g) => g.category))].filter(Boolean).sort(), [glyphs]);
  const inSet = useMemo(() => {
    const picked = set.startsWith("c:") ? glyphs.filter((g) => g.category === set.slice(2)) : matched ? glyphs.filter((g) => matched.has(g.name)) : glyphs;
    if (!browse && !plain) return picked;
    const ordered = lettersFirst(picked);
    return [...ordered.filter((g) => g.svg), ...ordered.filter((g) => !g.svg)];
  }, [glyphs, set, matched, browse, plain]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return inSet;
    // Every word must be in the name; a character or its code point also finds it.
    const words = q.split(/\s+/);
    const code = q.replace(/^u\+/, "");
    return inSet.filter((g) => words.every((w) => g.name.toLowerCase().includes(w)) || g.character === query.trim() || g.unicode?.toLowerCase() === code);
  }, [inSet, query]);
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
  useLayoutEffect(measure, [measure, shown.length, grid]);
  const columns = grid ? COLUMNS : 1;
  const rows = Math.ceil(shown.length / columns);
  const { first, last } = rowWindow(rows, box.row, box.top, box.height);
  const label = (g: GlyphSummary) => (title ? title(g.name) : t("Add {glyph} to the text", { glyph: g.name }));
  return (
    <aside className="text-glyphs" aria-label={t("Glyphs")}>
      <label className="search">
        <SearchIcon />
        <input ref={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Find a glyph")} aria-label={t("Find a glyph")} title={t("Ctrl+F · Enter takes the first match")}
          onKeyDown={(e) => { if (e.key === "Enter" && shown.length) onPick(shown[0]); }} />
      </label>
      {browse && (
        <div className="glyph-browse">
          <select className="text-input" value={set} aria-label={t("Glyph set")} onChange={(e) => setSet(e.target.value)}>
            <option value="">{t("All glyphs")}</option>
            {categories.map((c) => <option key={c} value={`c:${c}`}>{t(c)}</option>)}
            {filters.map((f) => <option key={f.name} value={`f:${f.name}`}>{f.name}</option>)}
          </select>
          <button type="button" className={`segment${grid ? " is-selected" : ""}`} aria-pressed={grid} onClick={() => pickView("grid")}>{t("Grid")}</button>
          <button type="button" className={`segment${grid ? "" : " is-selected"}`} aria-pressed={!grid} onClick={() => pickView("list")}>{t("List")}</button>
        </div>
      )}
      {shown.length === 0 && glyphs.length > 0 && <div className="empty"><p className="k-caption muted">{t("No glyph is called that.")}</p><button type="button" className="btn btn-secondary btn-sm" onClick={() => setQuery("")}>{t("Clear search")}</button></div>}
      <ul ref={list} onScroll={measure} className={grid ? "is-grid" : undefined}>
        {first > 0 && <li aria-hidden="true" style={{ height: first * box.row }} />}
        {grid ? Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i).map((row) => (
          <li key={row} aria-posinset={row + 1} aria-setsize={rows}>
            {shown.slice(row * COLUMNS, (row + 1) * COLUMNS).map((g) => (
              <button type="button" key={g.name} className={`glyph-tile${g.name === current ? " is-selected" : ""}${g.svg ? "" : " is-empty"}`} title={label(g)} aria-label={label(g)} aria-current={g.name === current || undefined} onClick={() => onPick(g)}>
                {g.character?.trim() ? <bdi>{g.character}</bdi> : <bdi className="glyph-tile-name">{g.name}</bdi>}
              </button>
            ))}
          </li>
        )) : shown.slice(first, last).map((g, i) => (
          <li key={g.name} aria-posinset={first + i + 1} aria-setsize={shown.length}>
            <button type="button" className={`list-item${g.name === current ? " is-selected" : ""}`} title={label(g)} onClick={() => onPick(g)}>
              <span className="text-glyphs-char" aria-hidden="true">{g.character?.trim() || "·"}</span>
              <span className="text-glyphs-name">{g.name}</span>
              <span className="list-meta">{g.svg ? t("drawn") : t("empty")}</span>
            </button>
          </li>
        ))}
        {last < rows && <li aria-hidden="true" style={{ height: (rows - last) * box.row }} />}
      </ul>
    </aside>
  );
}
