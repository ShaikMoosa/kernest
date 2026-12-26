import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../../lib/i18n";

export interface AddItem {
  label: string;
  shortcut?: string;
  /** Other names it is found by, such as the menu's own. */
  words?: string;
  /** Why it can't be added right now. */
  blocked?: string;
  run: () => void;
}

export interface AddGroup { title: string; items: AddItem[] }

/** The new layout's one menu of everything that can be added (SMO-534). */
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

  return createPortal(
    <>
      <span className="tool-menu-scrim" onPointerDown={onClose} />
      <dialog open ref={root} className="add-menu" aria-label={t("Add anything")} onKeyDown={onKey}>
        <input ref={field} className="add-menu-search" value={query} placeholder={t("Add anything")} aria-label={t("Add anything")} onChange={(e) => setQuery(e.target.value)} />
        <div className="add-menu-groups">
          {shown.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              {g.items.map((i) => (
                <button key={i.label} type="button" disabled={!!i.blocked} title={i.blocked} onClick={() => pick(i)}>
                  <span>{i.label}</span>{i.shortcut && <kbd>{i.shortcut}</kbd>}
                </button>
              ))}
            </section>
          ))}
          {!shown.length && <p className="k-caption muted">{t("Nothing to add is called that.")}</p>}
        </div>
      </dialog>
    </>,
    document.body,
  );
}
