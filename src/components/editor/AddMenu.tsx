import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../../lib/i18n";
import { SearchIcon } from "../Icons";

/** The drawing's line icons, as path data. */
const ICONS = {
  rect: "M5 5h14v14H5z",
  ellipse: "M4 12a8 8 0 1016 0 8 8 0 10-16 0M12 4v16",
  pen: "M12 3l6 9-4 8h-4l-4-8zM12 3v9",
  pencil: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  part: "M12 3l4 4-4 4-4-4zM6 9l4 4-4 4-4-4zM18 9l4 4-4 4-4-4zM12 15l4 4-4 4-4-4z",
  spark: "M12 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2z",
  drop: "M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z",
  guide: "M4 12h16M12 5v2M12 17v2",
  anchor: "M12 4l6 8-6 8-6-8z",
  note: "M4 5h16v11H10l-6 4z",
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
};

export interface AddItem {
  label: string;
  icon: keyof typeof ICONS;
  shortcut?: string;
  /** Other names it is found by, such as the menu's own. */
  words?: string;
  /** Why it can't be added right now. */
  blocked?: string;
  run: () => void;
}

/** A group stands in one of three columns; `more` runs under them. */
export interface AddGroup { title: string; column: 0 | 1 | 2 | "more"; items: AddItem[] }

/** The one menu of everything that can be added (SMO-534). */
export function AddMenu({ groups, onClose }: { groups: AddGroup[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const picked = useRef(false);
  useEffect(() => {
    // Closed without picking: back to whatever had the keyboard. After a pick it
    // stays with what the pick opened.
    const before = document.activeElement as HTMLElement | null;
    field.current?.focus();
    return () => { if (!picked.current) before?.focus?.(); };
  }, []);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => words.every((w) => `${i.label} ${i.words ?? ""} ${g.title}`.toLowerCase().includes(w))) })).filter((g) => g.items.length);
  const pick = (item: AddItem) => { if (item.blocked) return; picked.current = true; onClose(); item.run(); };

  const onKey = (e: KeyboardEvent) => {
    // The menu owns the keyboard: nothing reaches the canvas.
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
    if (e.key === "Enter" && e.target === field.current) {
      e.preventDefault();
      const first = shown.flatMap((g) => g.items).find((i) => !i.blocked);
      if (first) pick(first);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Tab") return;
    const stops = [field.current!, ...root.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const step = e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1;
    e.preventDefault();
    stops[(stops.indexOf(document.activeElement as HTMLButtonElement) + step + stops.length) % stops.length].focus();
  };

  const group = (g: AddGroup) => (
    <section key={g.title} className={g.column === "more" ? "add-menu-more" : undefined}>
      <h3>{g.title}</h3>
      {g.items.map((i) => (
        <button key={i.label} type="button" disabled={!!i.blocked} title={i.blocked} onClick={() => pick(i)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[i.icon]} /></svg>
          <span>{i.label}</span>{i.shortcut && <kbd>{i.shortcut}</kbd>}
        </button>
      ))}
    </section>
  );

  return createPortal(
    <>
      <span className="tool-menu-scrim" onPointerDown={onClose} />
      <dialog open ref={root} className="add-menu" aria-label={t("Add anything")} onKeyDown={onKey}>
        <div className="add-menu-search">
          <SearchIcon />
          <input ref={field} value={query} placeholder={t("Add anything")} aria-label={t("Add anything")} onChange={(e) => setQuery(e.target.value)} />
          <span className="k-caption muted">{t("Esc to close")}</span>
        </div>
        <div className="add-menu-groups">
          {([0, 1, 2] as const).map((column) => <div key={column} className="add-menu-column">{shown.filter((g) => g.column === column).map(group)}</div>)}
          {shown.filter((g) => g.column === "more").map(group)}
          {!shown.length && <p className="k-caption muted">{t("Nothing to add is called that.")}</p>}
        </div>
      </dialog>
    </>,
    document.body,
  );
}
