import { useEffect, useState } from "react";

// The same width as the small-window rules in app.css.
const NARROW = "(max-width: 1199px)";

/**
 * Small windows: the left rail opens the left panel as a drawer, and View › Show Right Panel
 * works the right one. The Glyphs screen opens it as a drawer; Draw and Words keep it
 * until it is put away for more canvas.
 */
export function usePanelDrawers(glyphsScreen: boolean) {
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
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const on = () => setNarrow(query.matches);
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, []);
  return {
    /** The panel only folds away below this width. */
    narrow,
    shown: glyphsScreen ? open.end : !endHidden,
    toggle: () => (glyphsScreen ? setOpen((o) => ({ ...o, end: !o.end })) : setEndHidden((h) => !h)),
  };
}
