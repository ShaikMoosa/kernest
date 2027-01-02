import { useCallback } from "react";
import { t } from "../../lib/i18n";

/** The name field of one whole shape (SMO-534). Enter or leaving it saves, Esc puts the old name back. */
export function ShapeName({ name, placeholder, disabled, onRename, takeFocus, onDone, label }: { name: string; placeholder: string; disabled: boolean; onRename: (name: string) => void; takeFocus?: boolean; onDone?: () => void; label?: string }) {
  // A click on the canvas swaps this field out before it loses the keyboard, which
  // would drop what was typed: leave it first, so it is saved.
  const field = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    if (takeFocus) { el.focus(); el.select(); }
    const down = (e: PointerEvent) => { if (e.target !== el && document.activeElement === el) el.blur(); };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [takeFocus]);
  return (
    <label className="shape-name-field">
      <span className="k-caption muted">{label ?? t("Shape name")}</span>
      <input ref={field} className="text-input" key={name} defaultValue={name} placeholder={placeholder} maxLength={100} disabled={disabled}
        onBlur={(e) => { if (e.currentTarget.value.trim() !== name) onRename(e.currentTarget.value.trim()); onDone?.(); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = name;
          if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
        }} />
    </label>
  );
}
