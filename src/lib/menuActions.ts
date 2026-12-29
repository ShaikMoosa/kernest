import type { Menu, MenuItem } from "../components/TitleBar";
import { SHORTCUT_ACTIONS } from "./shortcuts";
import { english } from "./i18n";

/** Stored for an action whose shortcut was removed: it matches no key. */
export const NO_SHORTCUT = "none";

/** A menu item that can be given a shortcut. */
export interface MenuAction {
  /** `menu:File>Export>Font…`, in English so it holds when the language changes. */
  id: string;
  label: string;
  /** The menu it is in. */
  group: string;
  /** The key the menu item has of its own. */
  shortcut?: string;
  run?: () => void;
}

const commandLabels = new Set(SHORTCUT_ACTIONS.map((a) => a.label));

/** English label without the trailing dots menus add to it. */
const plain = (label: string) => english(label).replace(/(…|\.\.\.)$/, "");

/** The command (from the registry) a menu item stands for, if it is one. */
export function commandFor(label: string): string | undefined {
  const name = plain(label);
  return commandLabels.has(name) ? SHORTCUT_ACTIONS.find((a) => a.label === name)?.id : undefined;
}

/**
 * Every menu item that isn't already a command: all of them can be given a
 * shortcut. `skip` holds labels handled elsewhere (scripts); lists that change
 * with what was opened (Open Recent) are left out.
 */
export function menuActions(menus: Menu[], skip: ReadonlySet<string> = new Set()): MenuAction[] {
  const out: MenuAction[] = [];
  const seen = new Set<string>();
  const walk = (items: MenuItem[], group: string, path: string[], shown: string[]) => {
    for (const item of items) {
      const name = english(item.label);
      if (item.submenu) {
        if (name !== "Open Recent") walk(item.submenu, group, [...path, name], [...shown, item.label]);
        continue;
      }
      if (skip.has(item.label) || commandFor(item.label)) continue;
      const id = `menu:${[...path, name].join(">")}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label: [...shown, item.label].join(" › "), group, shortcut: item.shortcut, run: item.onSelect });
    }
  };
  for (const menu of menus) walk(menu.items, menu.label, [english(menu.label)], []);
  return out;
}

/** The menus, showing the shortcuts given to their items. */
export function withShortcuts(menus: Menu[], overrides: Record<string, string>): Menu[] {
  const walk = (items: MenuItem[], path: string[]): MenuItem[] =>
    items.map((item) => {
      const here = [...path, english(item.label)];
      if (item.submenu) return { ...item, submenu: walk(item.submenu, here) };
      const own = overrides[`menu:${here.join(">")}`];
      const shortcut = own ?? item.shortcut;
      return { ...item, shortcut: shortcut === NO_SHORTCUT ? undefined : shortcut };
    });
  return menus.map((m) => ({ ...m, items: walk(m.items, [english(m.label)]) }));
}
