import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Menu, MenuItem } from "./TitleBar";
import { SearchIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { Searchable } from "../lib/menuFilter";
import { handbookPages, search, type HelpPage, type SearchGlyph } from "../lib/search";

interface Command extends Searchable {
  shortcut?: string;
  onSelect: () => void;
}

/** A page of the settings the search can open. */
export interface SettingsPlace extends Searchable {
  onSelect: () => void;
}

interface Row {
  key: string;
  label: string;
  where: string;
  shortcut?: string;
  onSelect: () => void;
}

interface Props {
  menus: Menu[];
  glyphs: SearchGlyph[];
  settings: SettingsPlace[];
  onGlyph: (name: string) => void;
  onHandbook: (anchor: string) => void;
  onClose: () => void;
}

/** Words people use for a command that it is not named after. */
const alsoCalled = (): Record<string, string> => ({
  [t("Offset Curve…")]: t("make bolder thicker weight"),
  [t("Remove Overlap")]: t("merge join shapes"),
  [t("Transformations…")]: t("scale rotate slant mirror"),
  [t("Round Corners…")]: t("soften"),
});

function flatten(items: MenuItem[], prefix: string, out: Command[], also: Record<string, string>) {
  for (const it of items) {
    if (it.submenu) {
      flatten(it.submenu, `${prefix} › ${it.label}`, out, also);
    } else if (it.onSelect && !it.disabled) {
      const names = also[it.label] ? [...(it.oldNames ?? []), also[it.label]] : it.oldNames;
      out.push({ path: prefix, label: it.label, oldNames: names, shortcut: it.shortcut, onSelect: it.onSelect });
    }
  }
}

/** The new layout's search (SMO-533): find a command, a setting, a glyph or a Handbook page. */
export function SearchPalette({ menus, glyphs, settings, onGlyph, onHandbook, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [help, setHelp] = useState<HelpPage[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const commands = useMemo(() => {
    const out: Command[] = [];
    const also = alsoCalled();
    for (const m of menus) flatten(m.items, m.label, out, also);
    return out;
  }, [menus]);
  // The Handbook is long, so it loads only once search is opened.
  useEffect(() => {
    let live = true;
    import("../../docs/HANDBOOK.md?raw").then((m) => { if (live) setHelp(handbookPages(m.default)); }, () => {});
    return () => { live = false; };
  }, []);
  const groups = useMemo(() => {
    const found = search({ commands, settings, glyphs, help }, query);
    const rows: { name: string; rows: Row[] }[] = [
      { name: t("Commands"), rows: found.commands.map((c) => ({ key: `c:${c.path}/${c.label}`, label: c.label, where: c.path, shortcut: c.shortcut, onSelect: c.onSelect })) },
      { name: t("Settings"), rows: found.settings.map((s) => ({ key: `s:${s.path}/${s.label}`, label: s.label, where: s.path, onSelect: s.onSelect })) },
      { name: t("Glyphs"), rows: found.glyphs.map((g) => ({ key: `g:${g.name}`, label: g.name, where: [g.character?.trim(), g.unicode && `U+${g.unicode}`].filter(Boolean).join(" · "), onSelect: () => onGlyph(g.name) })) },
      { name: t("Handbook"), rows: found.help.map((h) => ({ key: `h:${h.anchor}`, label: h.label, where: h.path, onSelect: () => onHandbook(h.anchor) })) },
    ].filter((g) => g.rows.length);
    // A glyph named exactly comes before the commands that merely contain the word.
    const exact = found.glyphs[0];
    if (exact && (exact.name === query.trim() || exact.character === query.trim())) rows.sort((a, b) => Number(b.name === t("Glyphs")) - Number(a.name === t("Glyphs")));
    return rows;
  }, [commands, settings, glyphs, help, query, onGlyph, onHandbook]);
  const shown = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { listRef.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" }); }, [index]);

  const run = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    // After the palette closes, so dialogs the choice opens get the focus.
    setTimeout(row.onSelect, 0);
  };

  let at = -1;
  return (
    <div className="scrim" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <dialog open className="dialog menu-search search-palette" aria-modal="true" aria-label={t("Search")}>
        <label className="search menu-search-input">
          <SearchIcon />
          <input ref={inputRef} value={query} placeholder={t("Search commands, glyphs, settings and help…")} aria-label={t("Search")}
            role="combobox" aria-expanded="true" aria-controls="search-results" aria-activedescendant={shown.length ? `search-row-${index}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); onClose(); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, shown.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); run(shown[index]); }
            }} />
        </label>
        {/* The input keeps the focus and points at the row: a select cannot do that, or hold these rows. */}
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role */}
        <div ref={listRef} id="search-results" className="menu-search-list" role="listbox" aria-label={t("Search")}>
          {groups.map((g) => (
            <Fragment key={g.name}>
              <div role="presentation" className="search-group k-caption muted">{g.name}</div>
              {g.rows.map((row) => {
                const i = ++at;
                return (
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
                  <div key={`${i}:${row.key}`} id={`search-row-${i}`} role="option" aria-selected={i === index} tabIndex={-1}
                    className={`menu-search-item${i === index ? " is-active" : ""}`}
                    onMouseEnter={() => setIndex(i)} onClick={() => run(row)} onKeyDown={(e) => { if (e.key === "Enter") run(row); }}>
                    <span className="k-body">{row.label}</span>
                    <span className="k-caption muted">{row.where}</span>
                    <span className="spacer" />
                    {row.shortcut && <span className="k-caption muted menu-search-key">{row.shortcut}</span>}
                  </div>
                );
              })}
            </Fragment>
          ))}
          {shown.length === 0 && <div className="k-caption muted menu-search-empty">{t("Nothing matches “{query}”", { query })}</div>}
        </div>
      </dialog>
    </div>
  );
}
