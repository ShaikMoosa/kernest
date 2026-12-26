import { useEffect, useRef, useState, type ReactNode } from "react";
import { Segmented } from "../ui/Segmented";
import { backend, type GlyphSummary } from "../../lib/backend";
import { t } from "../../lib/i18n";

type Tab = "layers" | "glyphs" | "parts";
const KEY = "kernest.drawLeftTab";

const stored = (): Tab => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "glyphs" || v === "parts" ? v : "layers";
  } catch { return "layers"; }
};

/** The new layout's left panel: Layers, Glyphs and Parts, one at a time (SMO-534). */
export function LeftTabs({ layers, glyphs, parts }: { layers: ReactNode; glyphs: ReactNode; parts: ReactNode }) {
  const [tab, setTab] = useState(stored);
  const root = useRef<HTMLDivElement>(null);
  const pick = (next: Tab) => {
    setTab(next);
    try { localStorage.setItem(KEY, next); } catch { /* a convenience only */ }
  };
  // What asks for a hidden tab brings it up: Ctrl+F, and a narrow window's side buttons.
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
      const part = (e as CustomEvent<string | undefined>).detail;
      if (part) setTab(part === ".text-glyphs" ? "glyphs" : "layers");
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("kernest:drawer", onDrawer);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("kernest:drawer", onDrawer); };
  }, []);
  return (
    <div ref={root} className="left-tabs">
      <Segmented label={t("Left panel")} value={tab} onChange={pick}
        options={[{ value: "layers", label: t("Layers") }, { value: "glyphs", label: t("Glyphs") }, { value: "parts", label: t("Parts") }]} />
      <div className="left-tab" hidden={tab !== "layers"}>{layers}</div>
      {/* Kept while hidden, so the search and the place in the list stay. */}
      <div className="left-tab is-glyphs" hidden={tab !== "glyphs"}>{glyphs}</div>
      {tab === "parts" && <div className="left-tab">{parts}</div>}
    </div>
  );
}

/** Parts are the glyphs made to be reused: names that start with "_", and marks. */
const isPart = (g: GlyphSummary) => g.name.startsWith("_") || g.category === "Mark";
/** Corners, caps, segments and brushes go on a path, not into the glyph as a component. */
const goesOnPath = (name: string) => /^_(corner|cap|segment|brush)\b/.test(name);

interface PartsProps {
  masterId: string;
  version: number;
  current: string;
  locked: boolean;
  onOpen?: (name: string) => void;
  onAdd: (name: string) => void;
}

/** A plain list of the font's parts; pictures and dragging come with stage 3. */
export function PartsList({ masterId, version, current, locked, onOpen, onAdd }: PartsProps) {
  const [parts, setParts] = useState<GlyphSummary[]>();
  useEffect(() => {
    let live = true;
    backend.fontView(masterId).then((view) => { if (live) setParts(view.glyphs.filter(isPart)); }, () => {});
    return () => { live = false; };
  }, [masterId, version]);
  if (!parts) return null;
  if (!parts.length) return <p className="k-caption muted parts-empty">{t("No parts yet. Select shapes and choose Make part.")}</p>;
  return (
    <ul className="parts-list">
      {parts.map((g) => (
        <li key={g.name}>
          <button type="button" className={`list-item${g.name === current ? " is-selected" : ""}`} title={t("Open {glyph}", { glyph: g.name })} disabled={!onOpen} onClick={() => onOpen?.(g.name)}>
            <bdi>{g.name}</bdi>
          </button>
          {!goesOnPath(g.name) && g.name !== current && (
            <button type="button" className="icon-btn" disabled={locked} aria-label={t("Add {glyph} to this glyph", { glyph: g.name })} title={t("Add {glyph} to this glyph", { glyph: g.name })} onClick={() => onAdd(g.name)}>+</button>
          )}
        </li>
      ))}
    </ul>
  );
}
