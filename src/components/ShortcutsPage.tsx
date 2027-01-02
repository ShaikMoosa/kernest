import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ScriptEntry } from "../lib/backend";
import { NO_SHORTCUT, type MenuAction } from "../lib/menuActions";
import { isCanvasKey, keysFor, loadPreset, subscribePreset } from "../lib/preset";
import { rowMatches, sameKeys, searchKeys } from "../lib/shortcuts";
import { shortcutRows, type ShortcutRow } from "../lib/shortcutRows";
import { t, tn } from "../lib/i18n";
import { TOOLS } from "./EditToolbar";
import { ContextMenu } from "./ContextMenu";
import { SearchIcon } from "./Icons";
import { loadHints, saveHints, showKeysOn, subscribeHints } from "../lib/keyHints";

interface Props {
  shortcuts: Record<string, string>;
  menuActions: MenuAction[];
  scripts: ScriptEntry[];
  /** The action whose new keys are being pressed. */
  recording: string | null;
  onRecord: (action: string | null) => void;
  onSetShortcut: (action: string, shortcut: string) => void;
  onResetShortcuts: () => void;
}

type Show = "everyday" | "all" | "changed" | "clashes";

/** What a new designer uses all day, in the drawn order. */
const EVERYDAY = ["tool-select", "tool-pen", "tool-rect", "tool-ellipse", "add-anything", "tool-hand", "tool-knife", "search", "next-letter", "hold-preview", "export"];
const KEY_NAMES: Record<string, string> = { PageDown: "PgDn", PageUp: "PgUp" };

function Keys({ text }: { text: string }) {
  if (!text) return <span className="muted">—</span>;
  return <span className="keys" dir="ltr">{text.split("+").map((k) => <kbd key={k} className="shortcut-keys">{KEY_NAMES[k] ?? k}</kbd>)}</span>;
}

/** The Settings › Shortcuts: a table, search by pressing keys, clashes and a sheet to print. */
export function ShortcutsPage({ shortcuts, menuActions, scripts, recording, onRecord, onSetShortcut, onResetShortcuts }: Props) {
  const [show, setShow] = useState<Show>("everyday");
  const [text, setText] = useState("");
  /** Keys pressed in the search box; while set they are the search. */
  const [pressed, setPressed] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  const showKeys = useSyncExternalStore(subscribeHints, showKeysOn);
  const remind = useSyncExternalStore(subscribeHints, () => loadHints().remind);
  const learn = (label: string, on: boolean, change: (on: boolean) => void) => (
    <label className="shortcuts-learn"><span className="k-label">{label}</span><input type="checkbox" role="switch" className="switch" aria-checked={on} checked={on} onChange={(e) => change(e.target.checked)} /></label>
  );

  // While the search box has the keyboard, a combination is what to look for, not a command.
  useEffect(() => {
    if (!searching) return;
    const onKey = (e: KeyboardEvent) => {
      const keys = searchKeys(e);
      if (!keys) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPressed(keys);
      setText("");
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [searching]);

  const [menu, setMenu] = useState<{ x: number; y: number; row: ShortcutRow } | null>(null);
  const canvas = (id: string, label: string): ShortcutRow => ({ id, label, group: t("Draw"), where: t("Draw"), kind: "tool", current: keysFor(id, preset, shortcuts) });
  /** The table's names for the tools it calls something else. */
  const named: Record<string, string> = { select: t("Move"), pen: t("Draw"), knife: t("Cut") };
  const fixed: ShortcutRow[] = [
    ...TOOLS.map((tool) => canvas(`tool-${tool.id}`, named[tool.id] ?? t(tool.label))),
    canvas("add-anything", t("Add anything")),
    canvas("next-letter", t("Next letter")),
    canvas("hold-preview", t("Preview")),
    { id: "search", label: t("Search"), group: t("Commands"), where: t("Everywhere"), kind: "command", current: keysFor("search", preset, shortcuts) },
  ];
  // "Start from" leaves these alone, so it says how many there are.
  const kept = fixed.filter((r) => r.id.startsWith("tool-") && shortcuts[r.id] !== undefined);
  const rows = shortcutRows(shortcuts, menuActions, scripts, true, fixed);
  // The keys more than one action has.
  const clashing = new Set(rows.filter((r) => r.taken).map((r) => r.current.toLowerCase()));
  const searched = pressed !== null || text.trim() !== "";
  const visible = rows.filter((r) => {
    // A search looks everywhere.
    if (pressed !== null) return sameKeys(r.current, pressed);
    if (searched) return rowMatches(r, text);
    if (show === "everyday") return EVERYDAY.includes(r.id);
    if (show === "changed") return shortcuts[r.id] !== undefined;
    if (show === "clashes") return clashing.has(r.current.toLowerCase());
    return true;
  });
  const everyday = !searched && show === "everyday";
  if (everyday) visible.sort((x, y) => EVERYDAY.indexOf(x.id) - EVERYDAY.indexOf(y.id));
  const places = new Map<string, ShortcutRow[]>();
  for (const r of rows) if (r.current) places.set(r.where, [...(places.get(r.where) ?? []), r]);
  const sheet = [...places];

  return (
    <div className="shortcuts-page">
      <div className="shortcuts-main">
        <div className="shortcuts-top">
          <label className="search">
            <SearchIcon size={14} />
            <input placeholder={t("Search, or press keys")} aria-label={t("Search, or press keys")} value={pressed ?? text}
              onFocus={() => setSearching(true)} onBlur={() => setSearching(false)}
              onChange={(e) => { setText(pressed === null ? e.target.value : ""); setPressed(null); }}
              onKeyDown={(e) => { if (e.key === "Escape") { setText(""); setPressed(null); } }} />
          </label>
          <div className="segmented" role="group" aria-label={t("Show")}>
            {([["everyday", t("Everyday")], ["all", t("All")], ["changed", t("Changed")]] as const).map(([id, label]) => (
              <button key={id} type="button" className={`segment${!searched && show === id ? " is-selected" : ""}`} aria-pressed={!searched && show === id}
                onClick={() => { setShow(id); setText(""); setPressed(null); }}>{label}</button>
            ))}
          </div>
        </div>
        {kept.length > 0 && (
          <output className="k-caption muted row">
            {tn(kept.length, "{n} key you changed is kept", "{n} keys you changed are kept")}
            <button type="button" className="link-btn" onClick={() => kept.forEach((r) => onSetShortcut(r.id, ""))}>{t("Reset them")}</button>
          </output>
        )}
        <table className="shortcuts-table">
          <thead><tr><th scope="col">{t("Action")}</th><th scope="col">{t("Where")}</th><th scope="col">{t("Keys")}</th><th scope="col"><span className="sr-only">{t("Change")}</span></th></tr></thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className={recording === r.id ? "is-recording" : undefined}>
                <th scope="row">
                  <bdi>{r.label}</bdi>
                  {r.taken && <span className="k-caption muted">{t("Already used by {action}, which comes first.", { action: r.taken })}</span>}
                </th>
                <td className="muted"><bdi>{r.where}</bdi></td>
                <td>{recording === r.id ? <span className="shortcut-recording k-label">{isCanvasKey(r.id) ? t("Press a key, with or without Shift") : t("Press keys…")}</span> : <Keys text={r.current} />}</td>
                <td><div className="shortcuts-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRecord(recording === r.id ? null : r.id)}>{recording === r.id ? t("Cancel") : t("Change")}</button>
                  {shortcuts[r.id] !== undefined || (r.current && !r.builtin)
                    ? <button type="button" className="icon-btn" aria-haspopup="menu" aria-label={t("More for {name}", { name: r.label })} title={t("More for {name}", { name: r.label })}
                        onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom, row: r }); }}>⋯</button>
                    : <span className="shortcuts-gap" />}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="muted" role="status">{searched ? t("No action matches.") : t("Nothing changed yet.")}</p>}
      </div>
      <aside className="shortcuts-side">
        <section>
          <h4 className="k-label">{t("Learn as you go")}</h4>
          {learn(t("Show keys on buttons"), showKeys, (on) => saveHints({ ...loadHints(), showKeys: on }))}
          {learn(t("Remind me of a key after 3 clicks"), remind, (on) => saveHints({ ...loadHints(), remind: on }))}
        </section>
        <section>
          <h4 className="k-label">{t("Two actions, one key")}</h4>
          {clashing.size === 0
            ? <span className="pill pill-success">{t("None")}</span>
            : <button type="button" className="btn btn-secondary btn-sm" aria-pressed={!searched && show === "clashes"}
                onClick={() => { setShow(show === "clashes" ? "all" : "clashes"); setText(""); setPressed(null); }}>{tn(clashing.size, "{n} clash", "{n} clashes")}</button>}
        </section>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()}>{t("Print a sheet")}</button>
        <button type="button" className="link-btn" onClick={onResetShortcuts}>{t("Reset all")}</button>
      </aside>
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={menu.row.label} onClose={() => setMenu(null)} items={[
          ...(menu.row.current && !menu.row.builtin ? [{ label: t("Remove shortcut"), onSelect: () => onSetShortcut(menu.row.id, NO_SHORTCUT) }] : []),
          ...(shortcuts[menu.row.id] !== undefined ? [{ label: t("Reset"), onSelect: () => onSetShortcut(menu.row.id, "") }] : []),
        ]} />
      )}
      {/* Only printing shows this: every action that has keys, by where they work. */}
      {createPortal(
        <div className="print-sheet">
          <h1>{t("Kernest shortcuts")}</h1>
          <div>
            {sheet.map(([where, list]) => (
              <section key={where}>
                <h2><bdi>{where}</bdi></h2>
                <ul>{list.map((r) => <li key={r.id}><bdi>{r.label}</bdi><span dir="ltr">{r.current}</span></li>)}</ul>
              </section>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
