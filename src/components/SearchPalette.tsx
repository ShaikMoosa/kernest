import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Menu, MenuItem } from "./TitleBar";
import { SearchIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { Searchable } from "../lib/menuFilter";
import { handbookPages, search, type HelpPage, type SearchGlyph } from "../lib/search";
import { meant, namedBy } from "../lib/meaning";
import { filler, intents } from "../lib/intents";

interface Command extends Searchable {
  shortcut?: string;
  onSelect: () => void;
}

/** A page of the settings the search can open. */
export interface SettingsPlace extends Searchable {
  onSelect: () => void;
}

/** A screen or tool that isn't a menu command, which search by meaning can open. */
export interface Place {
  label: string;
  where: string;
  onSelect: () => void;
}

/** The picture beside a row, by what it is. */
const ICONS = {
  effect: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
  master: "M12 4 3 9l9 5 9-5zM3 15l9 5 9-5",
  command: "M5 19 19 5M5 10v9h9M19 14V5h-9",
  item: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z",
  help: "M4 5h16v11H10l-5 4v-4H4z",
};

/** A command's picture: effects and masters have their own. */
const kindOf = (path: string, label: string): keyof typeof ICONS => {
  if (path.startsWith(t("Filter"))) return "effect";
  // By the translated names: a word to look for would only fit one language.
  const aboutMasters = [t("Compare Masters…"), t("Show Master Compatibility"), t("Show All Masters")].includes(label)
    || path.split(" › ").some((part) => part === t("Master") || part === t("Masters"));
  return aboutMasters ? "master" : "command";
};

interface Row {
  icon: keyof typeof ICONS;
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
  /** By the ids the word list uses; only those that can be opened now. */
  places: Record<string, Place | undefined>;
  /** Opens a letter, for a command that only works on one. */
  onNeedsLetter?: () => void;
  onGlyph: (name: string) => void;
  onHandbook: (anchor: string) => void;
  onClose: () => void;
}

function flatten(items: MenuItem[], prefix: string, out: Command[], unavailable: Set<string>) {
  for (const it of items) {
    if (it.submenu) {
      flatten(it.submenu, `${prefix} › ${it.label}`, out, unavailable);
    } else if (it.onSelect && !it.disabled) {
      out.push({ path: prefix, label: it.label, oldNames: it.oldNames, shortcut: it.shortcut, onSelect: it.onSelect });
    } else {
      unavailable.add(it.label);
    }
  }
}

/** How many answers by meaning lead the list. */
const MOST_MEANT = 5;

/** The search (SMO-533): find a command, a setting, a glyph or a Handbook page. */
export function SearchPalette({ menus, glyphs, settings, places, onNeedsLetter, onGlyph, onHandbook, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [help, setHelp] = useState<HelpPage[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { commands, unavailable } = useMemo(() => {
    const out: Command[] = [];
    const unavailable = new Set<string>();
    for (const m of menus) flatten(m.items, m.label, out, unavailable);
    return { commands: out, unavailable };
  }, [menus]);
  // The Handbook is long, so it loads only once search is opened.
  useEffect(() => {
    let live = true;
    import("../../docs/HANDBOOK.md?raw").then((m) => { if (live) setHelp(handbookPages(m.default)); }, () => {});
    return () => { live = false; };
  }, []);
  const groups = useMemo(() => {
    const found = search({ commands, settings, glyphs, help }, query);
    // Answers by meaning, taking turns between the intents so each gets a say.
    const asked = meant(intents(), query, filler());
    const best: Row[] = [];
    // Commands called what was typed stay with the commands, ahead of any meaning.
    const named = commands.filter((c) => namedBy(c.label, query));
    const byName = named.length > 0 || [...unavailable].some((label) => namedBy(label, query));
    const listed = new Set<string>(named.map((c) => c.label));
    for (let i = 0; i < 4 && best.length < MOST_MEANT; i++) {
      for (const intent of asked) {
        const target = intent.targets[i];
        if (!target || best.length >= MOST_MEANT) continue;
        let row: Row | null = null;
        if ("command" in target) {
          const c = commands.find((x) => x.label === target.command);
          if (c) row = { icon: kindOf(c.path, c.label), key: `m:${c.path}/${c.label}`, label: c.label, where: intent.why, shortcut: c.shortcut, onSelect: c.onSelect };
          else if (target.letter && onNeedsLetter && unavailable.has(target.command)) row = { icon: "command", key: `m:${target.command}`, label: target.command, where: t("Open a letter first"), onSelect: onNeedsLetter };
        } else if ("place" in target) {
          const place = places[target.place];
          if (place) row = { icon: target.place === "masters" ? "master" : "command", key: `m:${target.place}`, label: place.label, where: place.where, onSelect: place.onSelect };
        } else {
          const page = help.find((h) => h.anchor === target.help);
          if (page) row = { icon: "help", key: `m:${page.anchor}`, label: page.label, where: t("Handbook"), onSelect: () => onHandbook(page.anchor) };
        }
        if (row && !listed.has(row.label)) { listed.add(row.label); best.push(row); }
      }
    }
    const rows: { name: string; rows: Row[] }[] = [
      { name: t("Best match"), rows: best },
      { name: t("Commands"), rows: [...named, ...found.commands.filter((c) => !listed.has(c.label))].map((c): Row => ({ icon: kindOf(c.path, c.label), key: `c:${c.path}/${c.label}`, label: c.label, where: c.path, shortcut: c.shortcut, onSelect: c.onSelect })) },
      { name: t("Settings"), rows: found.settings.map((s): Row => ({ icon: "item", key: `s:${s.path}/${s.label}`, label: s.label, where: s.path, onSelect: s.onSelect })) },
      { name: t("Glyphs"), rows: found.glyphs.map((g): Row => ({ icon: "item", key: `g:${g.name}`, label: g.name, where: [g.character?.trim(), g.unicode && `U+${g.unicode}`].filter(Boolean).join(" · "), onSelect: () => onGlyph(g.name) })) },
      { name: t("Help"), rows: found.help.map((h): Row => ({ icon: "help", key: `h:${h.anchor}`, label: h.label, where: h.path, onSelect: () => onHandbook(h.anchor) })) },
    ].filter((g) => g.rows.length);
    // Best match leads only when no command has that name.
    if (byName && rows[0]?.name === t("Best match") && rows[1]?.name === t("Commands")) [rows[0], rows[1]] = [rows[1], rows[0]];
    // A glyph named exactly comes before the commands that merely contain the word.
    const exact = found.glyphs[0];
    if (exact && (exact.name === query.trim() || exact.character === query.trim())) rows.sort((a, b) => Number(b.name === t("Glyphs")) - Number(a.name === t("Glyphs")));
    return rows;
  }, [commands, unavailable, settings, places, onNeedsLetter, glyphs, help, query, onGlyph, onHandbook]);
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
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); onClose(); }
              else if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, shown.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); run(shown[index]); }
            }} />
          <kbd>{"Esc"}</kbd>
        </label>
        {/* The arrows move the highlight while the input keeps the focus, so say which row it is on. */}
        <output className="sr-only">{shown[index] && `${shown[index].label} ${shown[index].where}`}</output>
        <div ref={listRef} className="menu-search-list">
          {groups.map((g) => (
            <Fragment key={g.name}>
              <div className="search-group k-caption muted">{g.name}</div>
              {g.rows.map((row) => {
                const i = ++at;
                return (
                  <button key={`${i}:${row.key}`} type="button" tabIndex={-1} aria-current={i === index || undefined}
                    className={`menu-search-item${i === index ? " is-active" : ""}`}
                    onMouseEnter={() => setIndex(i)} onClick={() => run(row)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[row.icon]} /></svg>
                    <span className="k-body">{row.label}</span>
                    <span className="k-caption muted">{row.where}</span>
                    <span className="spacer" />
                    {row.shortcut && <span className="k-caption muted menu-search-key">{row.shortcut}</span>}
                    {i === index && <kbd>{t("Enter")}</kbd>}
                  </button>
                );
              })}
            </Fragment>
          ))}
          {shown.length === 0 && <div className="k-caption muted menu-search-empty">{t("Nothing matches “{query}”", { query })}</div>}
        </div>
        <p className="menu-search-foot k-caption muted">{t("Finds tools, glyphs, settings and help. The old names work too, such as “Offset Curve”.")}</p>
      </dialog>
    </div>
  );
}
