import { useEffect, useState } from "react";
import { t } from "../lib/i18n";

/** Opens the side panels as drawers in a narrow window (shown under 1200 px by CSS). */
export function PanelToggles() {
  const [open, setOpen] = useState({ start: false, end: false });
  useEffect(() => {
    document.documentElement.dataset.drawerStart = open.start ? "open" : "";
    document.documentElement.dataset.drawerEnd = open.end ? "open" : "";
  }, [open]);
  useEffect(() => {
    if (!open.start && !open.end) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen({ start: false, end: false }); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const button = (side: "start" | "end", label: string, bar: string) => (
    <button type="button" className={`icon-btn drawer-toggle drawer-${side}`} aria-pressed={open[side]} aria-label={label} title={label}
      onClick={() => setOpen((o) => ({ ...o, [side]: !o[side] }))}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d={bar} />
      </svg>
    </button>
  );
  return <>{button("start", t("Left panel"), "M9 4v16")}{button("end", t("Right panel"), "M15 4v16")}</>;
}
