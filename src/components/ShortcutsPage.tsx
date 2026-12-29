import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ScriptEntry } from "../lib/backend";
import { NO_SHORTCUT, type MenuAction } from "../lib/menuActions";
import { keyText, loadPreset, subscribePreset } from "../lib/preset";
import { rowMatches, sameKeys, searchKeys } from "../lib/shortcuts";
import { shortcutRows, type ShortcutRow } from "../lib/shortcutRows";
import { t, tn } from "../lib/i18n";
import { TOOLS, toolKey } from "./EditToolbar";
import { CloseIcon, SearchIcon } from "./Icons";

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

/** What a new designer uses all day. */
const EVERYDAY = new Set(["tool:select", "tool:pen", "tool:rect", "tool:ellipse", "tool:hand", "tool:knife", "fixed:search", "save", "undo", "redo", "export"]);

function Keys({ text }: { text: string }) {
  if (!text) return <span className="muted">—</span>;
  return <span className="keys" dir="ltr">{text.split("+").map((k) => <kbd key={k} className="shortcut-keys">{k}</kbd>)}</span>;
}

/** The new layout's Settings › Shortcuts: a table, search by pressing keys, clashes and a sheet to print. */
export function ShortcutsPage({ shortcuts, menuActions, scripts, recording, onRecord, onSetShortcut, onResetShortcuts }: Props) {
  const [show, setShow] = useState<Show>("everyday");
  const [text, setText] = useState("");
  /** Keys pressed in the search box; while set they are the search. */
  const [pressed, setPressed] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const preset = useSyncExternalStore(subscribePreset, loadPreset);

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

  const fixed: ShortcutRow[] = [
    ...TOOLS.map((tool): ShortcutRow => ({ id: `tool:${tool.id}`, label: t(tool.label), group: t("Draw"), where: t("Draw"), kind: "tool", current: keyText(toolKey(tool.id, preset)) })),
    { id: "fixed:search", label: t("Search menus"), group: t("Commands"), where: t("Everywhere"), kind: "fixed", current: "Ctrl+K" },
  ];
  const rows = shortcutRows(shortcuts, menuActions, scripts, true, fixed);
  // The keys more than one action has.
  const clashing = new Set(rows.filter((r) => r.taken).map((r) => r.current.toLowerCase()));
  const searched = pressed !== null || text.trim() !== "";
  const visible = rows.filter((r) => {
    // A search looks everywhere.
    if (pressed !== null) return sameKeys(r.current, pressed);
    if (searched) return rowMatches(r, text);
    if (show === "everyday") return EVERYDAY.has(r.id);
    if (show === "changed") return shortcuts[r.id] !== undefined;
    if (show === "clashes") return r.kind !== "tool" && clashing.has(r.current.toLowerCase());
    return true;
  });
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
                <td>{recording === r.id ? <span className="shortcut-recording k-label">{t("Press keys…")}</span> : <Keys text={r.current} />}</td>
                <td><div className="shortcuts-actions">
                  {r.kind === "tool" && <span className="k-caption muted">{t("Set by Start from")}</span>}
                  {r.kind === "fixed" && <span className="k-caption muted">{t("Always")}</span>}
                  {(r.kind === "command" || r.kind === "menu") && (
                    <>
                      {shortcuts[r.id] !== undefined && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetShortcut(r.id, "")}>{t("Reset")}</button>}
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRecord(recording === r.id ? null : r.id)}>{recording === r.id ? t("Cancel") : t("Change")}</button>
                      {r.current && !r.builtin
                        ? <button type="button" className="icon-btn" aria-label={t("Remove the shortcut of {action}", { action: r.label })} title={t("Remove shortcut")} onClick={() => onSetShortcut(r.id, NO_SHORTCUT)}><CloseIcon /></button>
                        : <span className="shortcuts-gap" />}
                    </>
                  )}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="muted" role="status">{searched ? t("No action matches.") : t("Nothing changed yet.")}</p>}
      </div>
      <aside className="shortcuts-side">
        <section>
          <h4 className="k-label">{t("Two actions, one key")}</h4>
          {clashing.size === 0
            ? <span className="shortcuts-none k-caption">{t("None")}</span>
            : <button type="button" className="btn btn-secondary btn-sm" aria-pressed={!searched && show === "clashes"}
                onClick={() => { setShow(show === "clashes" ? "all" : "clashes"); setText(""); setPressed(null); }}>{tn(clashing.size, "{n} clash", "{n} clashes")}</button>}
        </section>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()}>{t("Print a sheet")}</button>
        <button type="button" className="link-btn" onClick={onResetShortcuts}>{t("Reset All")}</button>
      </aside>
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
