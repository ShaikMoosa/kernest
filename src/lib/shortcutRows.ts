// The rows of the shortcut lists (SMO-542).

import { SHORTCUT_ACTIONS, effectiveShortcut, scriptActionId } from "./shortcuts";
import { NO_SHORTCUT, type MenuAction } from "./menuActions";
import type { ScriptEntry } from "./backend";
import { t } from "./i18n";

export interface ShortcutRow {
  id: string;
  label: string;
  /** The heading the dialog puts it under. */
  group: string;
  /** Where the key works, for the page's table. */
  where: string;
  kind: "command" | "menu" | "tool" | "fixed";
  /** The keys that run it, "" for none. */
  current: string;
  /** A menu item's own key, which can't be taken away. */
  builtin?: boolean;
  /** The action that gets these keys first. */
  taken?: string;
}

const shown = (text: string | undefined) => (text && text !== NO_SHORTCUT ? text : "");

/** Menu by menu, then scripts, then commands no menu holds. `builtins` also reads menu items' own keys. */
export function shortcutRows(overrides: Record<string, string>, menuActions: MenuAction[], scripts: ScriptEntry[], builtins = false, first: ShortcutRow[] = []): ShortcutRow[] {
  const commands: ShortcutRow[] = SHORTCUT_ACTIONS.map((a) => ({
    id: a.id,
    label: t(a.label),
    group: a.scope === "text" ? t("Text tabs") : t("Commands"),
    where: a.scope === "text" ? t("Text tabs") : a.scope === "glyph" ? t("Draw") : a.scope === "font" ? t("With a font open") : t("Everywhere"),
    kind: "command",
    current: shown(effectiveShortcut(a, overrides)),
  }));
  const items: ShortcutRow[] = menuActions.map((a) => {
    const own = builtins && overrides[a.id] === undefined ? a.shortcut : undefined;
    return { id: a.id, label: a.label, group: a.group, where: a.group, kind: "menu", current: own ?? shown(overrides[a.id]), builtin: !!(builtins && a.shortcut) };
  });
  const own: ShortcutRow[] = scripts.map((s) => {
    const id = scriptActionId(s);
    return { id, label: s.name, group: t("Scripts"), where: t("Scripts"), kind: "command", current: shown(overrides[id]) };
  });
  // The app's own commands get the keys first, then scripts, then menu items.
  const order = [...first, ...commands, ...own, ...items];
  const owner = new Map<string, string>();
  // A menu item with a command's own key is that command under its menu's name, not a second action.
  const same = new Set([...first, ...SHORTCUT_ACTIONS.map((a) => ({ kind: "command", current: a.default }))].filter((r) => r.kind !== "tool" && r.current).map((r) => r.current.toLowerCase()));
  // Tool keys work only on the canvas, so they clash only with each other.
  const canvas = new Map<string, string>();
  // The canvas reads its own fixed keys first, then these three, then the tools.
  const reserved: [string, string][] = [["T", t("Text")], ["Shift+V", t("Lasso Select")], ["Shift+!", t("Zoom to fit")], ["Shift+@", t("Zoom to Selection")],
    ["Home", t("Previous glyph")], ["End", t("Next glyph")], ["Del", t("Delete")], ["Backspace", t("Delete")], ["Enter", t("Smooth or corner point")]];
  for (const [keys, label] of reserved) canvas.set(keys.toLowerCase(), label);
  for (const id of ["next-letter", "hold-preview", "add-anything"]) {
    const row = first.find((r) => r.id === id);
    if (row?.current && !canvas.has(row.current.toLowerCase())) canvas.set(row.current.toLowerCase(), row.label);
  }
  return order.map((row) => {
    if (row.current && row.kind === "tool") {
      const keys = row.current.toLowerCase();
      const taken = canvas.get(keys);
      if (taken === undefined) canvas.set(keys, row.label);
      return taken === undefined || taken === row.label ? row : { ...row, taken };
    }
    if (!row.current) return row;
    const keys = row.current.toLowerCase();
    if (row.builtin && overrides[row.id] === undefined && same.has(keys)) return row;
    const taken = owner.get(keys);
    if (taken === undefined) owner.set(keys, row.label);
    return taken === undefined ? row : { ...row, taken };
  });
}
