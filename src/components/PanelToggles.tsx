import { useEffect, useState } from "react";
import { t } from "../lib/i18n";

/** Opens side panels as drawers in a narrow window (shown under 1200 px by CSS). */
export function PanelToggles() {
  const [open, setOpen] = useState({ start: false, end: false });
  // The editor and Text view keep their right panel; this puts it away for more canvas.
  const [endHidden, setEndHidden] = useState(false);
  useEffect(() => { document.documentElement.dataset.endHidden = endHidden ? "yes" : ""; }, [endHidden]);
  useEffect(() => {
    document.documentElement.dataset.drawerStart = open.start ? "open" : "";
    document.documentElement.dataset.drawerEnd = open.end ? "open" : "";
  }, [open]);
  // The left rail opens the drawer; touching the canvas closes it.
  useEffect(() => {
    const onRail = (e: Event) => {
      const part = (e as CustomEvent<string | undefined>).detail;
      setOpen((o) => ({ ...o, start: part ? true : !o.start }));
      if (part) requestAnimationFrame(() => document.querySelector(`.tab-panel:not([hidden]) ${part}`)?.scrollIntoView({ block: "nearest" }));
    };
    const onPointer = (e: PointerEvent) => {
      if ((e.target as Element).closest(".canvas-wrap, .text-stage")) setOpen((o) => (o.start ? { ...o, start: false } : o));
    };
    window.addEventListener("kernest:drawer", onRail);
    window.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("kernest:drawer", onRail); window.removeEventListener("pointerdown", onPointer, true); };
  }, []);
  useEffect(() => {
    if (!open.start && !open.end) return;
    // Heard first, and kept: the editor's own Escape would leave for Space as well.
    // A field being typed in, a dialog or a menu uses Escape itself.
    const own = 'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select, [contenteditable="true"], dialog, [role="dialog"], [role="menu"]';
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as Element).closest?.(own)) return;
      e.stopPropagation();
      setOpen({ start: false, end: false });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  const button = (key: string, label: string, bar: string, kind: string, pressed: boolean, onClick: () => void) => (
    <button key={key} type="button" className={`icon-btn drawer-toggle ${kind}`} aria-pressed={pressed} aria-label={label} title={label}
      onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d={bar} />
      </svg>
    </button>
  );
  // The left panel has its rail. The right one opens as a drawer in the Font View
  // and is already there elsewhere, where the button hides it.
  return (<>
    {button("end", t("Right panel"), "M15 4v16", "drawer-end", open.end, () => setOpen((o) => ({ ...o, end: !o.end })))}
    {button("keep", t("Right panel"), "M15 4v16", "drawer-keep", !endHidden, () => setEndHidden((h) => !h))}
  </>);
}
