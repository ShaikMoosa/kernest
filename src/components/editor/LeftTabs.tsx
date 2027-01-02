import { useEffect, useRef, useState, type ReactNode } from "react";
import { Segmented } from "../ui/Segmented";
import { t } from "../../lib/i18n";

type Tab = "layers" | "glyphs" | "parts";
const KEY = "kernest.drawLeftTab";

const stored = (): Tab => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "glyphs" || v === "parts" ? v : "layers";
  } catch { return "layers"; }
};

/** The left panel: Layers, Glyphs and Parts, one at a time (SMO-534). */
export function LeftTabs({ layers, glyphs, parts, footers, show }: { layers: ReactNode; glyphs: ReactNode; parts: ReactNode; footers: Record<Tab, ReactNode>;
  /** A tab to bring up when a view that lives on it opens. */
  show?: Tab }) {
  const [tab, setTab] = useState(stored);
  const root = useRef<HTMLDivElement>(null);
  // Brought up when `show` changes, during render rather than in an effect.
  const [shown, setShown] = useState<Tab>();
  if (shown !== show) {
    setShown(show);
    if (show) setTab(show);
  }
  const pick = (next: Tab) => {
    setTab(next);
    try { localStorage.setItem(KEY, next); } catch { /* a convenience only */ }
  };
  // What asks for a hidden tab brings it up: Ctrl+F, and a narrow window's buttons.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f" || !root.current?.offsetParent) return;
      const field = root.current.querySelector<HTMLInputElement>(".search input");
      if (!field || field.offsetParent) return;
      e.preventDefault();
      setTab("glyphs");
      requestAnimationFrame(() => field.select());
    };
    const onDrawer = (e: Event) => {
      setTab((e as CustomEvent<Tab>).detail);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("kernest:drawer", onDrawer);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("kernest:drawer", onDrawer); };
  }, []);
  return (
    <div ref={root} className="left-tabs" data-tab={tab}>
      <Segmented label={t("Left panel")} value={tab} onChange={pick}
        options={[{ value: "layers", label: t("Layers") }, { value: "glyphs", label: t("Glyphs") }, { value: "parts", label: t("Parts") }]} />
      <div className="left-tab" hidden={tab !== "layers"}>{layers}</div>
      {/* Kept while hidden, so the search and the place in the list stay. */}
      <div className="left-tab is-glyphs" hidden={tab !== "glyphs"}>{glyphs}</div>
      {tab === "parts" && <div className="left-tab">{parts}</div>}
      {footers[tab]}
    </div>
  );
}
