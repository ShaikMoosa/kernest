import { useCallback } from "react";
import { t } from "../../lib/i18n";

/** The name field of one whole shape (SMO-534). Enter or leaving it saves, Esc puts the old name back. */
export function ShapeName({ name, placeholder, disabled, onRename }: { name: string; placeholder: string; disabled: boolean; onRename: (name: string) => void }) {
  // A click on the canvas swaps this field out before it loses the keyboard, which
  // would drop what was typed: leave it first, so it is saved.
  const field = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    const down = (e: PointerEvent) => { if (e.target !== el && document.activeElement === el) el.blur(); };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);
  return (
    <label className="shape-name-field">
      <span className="k-caption muted">{t("Shape name")}</span>
      <input ref={field} className="text-input" key={name} defaultValue={name} placeholder={placeholder} maxLength={100} disabled={disabled}
        onBlur={(e) => { if (e.currentTarget.value.trim() !== name) onRename(e.currentTarget.value.trim()); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = name;
          if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
        }} />
    </label>
  );
}
