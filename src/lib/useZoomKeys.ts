// Ctrl+wheel, Ctrl+= / Ctrl+- and Ctrl+0 for the views that show glyphs or text
// at a size. The Edit View has its own, which zooms about the pointer.
import { useEffect, useRef, useState } from "react";

/** 1 zooms in, -1 out, 0 goes back to the default. */
export type ZoomStep = 1 | -1 | 0;

/** How far one step takes a size that has no steps of its own. */
export const ZOOM_FACTOR = 1.25;

export const zoomStepFor = (key: string): ZoomStep | null =>
  key === "=" || key === "+" ? 1 : key === "-" || key === "_" ? -1 : key === "0" ? 0 : null;

/**
 * Returns the ref for the element that takes Ctrl+wheel. The keys work anywhere in
 * the window while it is shown; with `shared`, for a panel beside something that
 * zooms too, only while the pointer is in the panel, or the focus is and the
 * pointer is off the drawing.
 */
export function useZoomKeys(zoom: (step: ZoomStep) => void, { enabled = true, shared = false } = {}) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const latest = useRef(zoom);
  useEffect(() => { latest.current = zoom; });

  useEffect(() => {
    if (!el || !enabled) return;
    // A mouse sends about 100 a notch, a trackpad pinch many small ones.
    let travel = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      travel += e.deltaY;
      if (Math.abs(travel) < 40) return;
      latest.current(travel < 0 ? 1 : -1);
      travel = 0;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      const step = zoomStepFor(e.key);
      // Hidden views stay mounted.
      if (step === null || !el.getClientRects().length) return;
      // Focus stays in the panel after a click on the drawing: the pointer decides.
      if (shared && !el.matches(":hover") && (document.querySelector(".canvas:hover") || !el.contains(document.activeElement))) return;
      // Not the page behind a dialog.
      const dialog = document.querySelector("[aria-modal='true'], dialog[open]");
      if (dialog && !dialog.contains(el)) return;
      e.preventDefault();
      if (shared) e.stopPropagation();
      latest.current(step);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    // A shared panel is asked first, so the view beside it doesn't zoom as well.
    window.addEventListener("keydown", onKey, shared);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey, shared);
    };
  }, [el, enabled, shared]);

  return setEl;
}
