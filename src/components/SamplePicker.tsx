import { useEffect, useRef, useState } from "react";
import { type SampleGroup } from "../lib/samples";
import { CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

/** Edit › Select Sample Text (Handbook 3.10.4): pick with the arrow keys or a click.
 * Pinned, it stays open after a choice. */
export function SamplePicker({ groups, current, onPick, onClose }: { groups: SampleGroup[]; current: string; onPick: (text: string) => void; onClose: () => void }) {
  const [pinned, setPinned] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); return close.current(); }
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const items = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(at + step + items.length) % items.length]?.focus();
    };
    const el = box.current;
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, []);
  // The string selected when the picker opened: it takes the focus once.
  const opened = useRef(current);
  useEffect(() => {
    const items = list.current?.querySelectorAll<HTMLButtonElement>("button");
    ([...(items ?? [])].find((b) => b.dataset.text === opened.current) ?? items?.[0])?.focus();
  }, []);
  return (
    <dialog open ref={box} className="sample-picker" aria-label={t("Select Sample Text")}>
      <header className="settings-row">
        <strong>{t("Select Sample Text")}</strong>
        <span className="spacer" />
        <button type="button" className={`btn btn-secondary btn-sm${pinned ? " is-on" : ""}`} aria-pressed={pinned} onClick={() => setPinned(!pinned)}>{t("Keep open")}</button>
        <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon size={14} /></button>
      </header>
      <div className="sample-picker-list" ref={list}>
        {groups.map((g, i) => (
          <fieldset key={i}>
            <legend className="k-overline muted">{g.name}</legend>
            {g.strings.map((s, j) => (
              <button key={j} type="button" data-text={s} dir="auto" className={s === current ? "is-selected" : undefined}
                onClick={() => { onPick(s); if (!pinned) onClose(); }}>{s}</button>
            ))}
          </fieldset>
        ))}
      </div>
    </dialog>
  );
}
