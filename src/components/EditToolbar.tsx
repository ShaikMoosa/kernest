// The editor's floating controls (SMO-508): the tool bar at the bottom centre, with
// related tools in a flyout, and one View popover with the zoom beside it.
import { useSimpleMode } from "../lib/mode";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { clicked, showKeysOn, subscribeHints } from "../lib/keyHints";
import { keysFor, ownKeys, subscribePreset, type Preset } from "../lib/preset";
import { t } from "../lib/i18n";
import { isPresetOn, matchingPreset } from "../lib/viewPresets";
import { Segmented } from "./ui/Segmented";

export type Tool = "select" | "pen" | "pencil" | "rect" | "ellipse" | "knife" | "pixel" | "annotate" | "hoi" | "tt" | "hand" | "measure" | "zoom" | "rotate" | "scale";
export type SelectShape = "rect" | "lasso";
export type ViewToggle = "nodes" | "metrics" | "anchors" | "guides" | "zones" | "background" | "metricNames" | "neighbours" | "ascender";

export const TOOLS: { id: Tool; label: string; icon: ReactNode }[] = [
  { id: "select", label: "Select", icon: <path d="M6 3l12 9-6 1-3 6z" /> },
  { id: "pen", label: "Pen", icon: <><path d="M12 3l6 10-6 8-6-8z" /><circle cx="12" cy="12" r="1.6" /></> },
  { id: "pencil", label: "Pencil", icon: <><path d="M4 20l1.2-4.6L15.8 4.8a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8z" /><path d="M14 6.6l3.4 3.4" /></> },
  { id: "rect", label: "Rectangle", icon: <rect x="5" y="6" width="14" height="12" rx="1" /> },
  { id: "ellipse", label: "Ellipse", icon: <ellipse cx="12" cy="12" rx="7.5" ry="6.5" /> },
  { id: "knife", label: "Knife", icon: <><path d="M4 20l9-9" /><path d="M13 11l3.2-5.4a2.1 2.1 0 0 1 3.6 2.1L15 13z" /></> },
  { id: "pixel", label: "Pixel", icon: <><rect x="4" y="4" width="7" height="7" /><rect x="13" y="13" width="7" height="7" /><rect x="4" y="13" width="7" height="7" opacity="0.4" /></> },
  { id: "annotate", label: "Annotate", icon: <><path d="M5 4h14v11H9l-4 4z" /><path d="M9 9h6" /></> },
  { id: "hoi", label: "Interpolation curves", icon: <><path d="M5 18C6 9 13 6 19 6" strokeDasharray="2 2" /><path d="M5 15l3 3-3 3-3-3z" /><path d="M19 3l3 3-3 3-3-3z" /></> },
  { id: "tt", label: "TrueType Instructor", icon: <><path d="M4 6h10M9 6v12" /><path d="M14 11h6M17 11v7" /><path d="M3 21h18" strokeDasharray="2 2" /></> },
  { id: "rotate", label: "Rotate", icon: <><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 3v4h-4" /></> },
  { id: "scale", label: "Scale", icon: <><path d="M4 20V9h11v11z" /><path d="M13 11l7-7M15 4h5v5" /></> },
  { id: "measure", label: "Measure", icon: <><path d="M4 20L20 4" /><path d="M4 15v5h5" /><path d="M20 9V4h-5" /></> },
  { id: "zoom", label: "Zoom", icon: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /><path d="M8 10.5h5M10.5 8v5" /></> },
  { id: "hand", label: "Hand", icon: <path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11V5a1.5 1.5 0 0 1 3 0v6V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-4.6-2.2L4 15a1.5 1.5 0 0 1 2.2-2z" /> },
];

const LASSO_ICON = <><path d="M12 5c4.4 0 8 2 8 4.6S16.4 14.2 12 14.2 4 12.2 4 9.6 7.6 5 12 5z" strokeDasharray="2.6 2" /><path d="M6.5 12.6c-.8 1.6.2 3.4 2 3.4 1.4 0 1.6 1.6.6 2.6" /></>;
const MORE_ICON = <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>;
const ADD_ICON = <path d="M12 5v14M5 12h14" />;
const PLUGIN_ICON = <path d="M9 3v4M15 3v4M6 7h12v4a6 6 0 0 1-12 0zM12 17v4" />;
const COMPONENT_ICON = <path d="M12 3l4 4-4 4-4-4zM6 9l4 4-4 4-4-4zM18 9l4 4-4 4-4-4zM12 15l4 4-4 4-4-4z" transform="translate(0 -1)" />;

/** Puts the keyboard on a flyout's first entry as it opens (a stable ref, so only then). */
const focusFirst = (el: HTMLButtonElement | null) => el?.focus();

/** The key that picks a tool, as the preset or the user has it. */
export function toolKey(id: Tool, preset: Preset): string {
  return keysFor(`tool-${id}`, preset);
}

/** "Rectangle · R", for tooltips and the status bar. */
export function toolName(id: Tool, preset: Preset, lasso = false): string {
  if (id === "select" && lasso) return `${t("Lasso Select")} · Shift+V`;
  return [t(TOOLS.find((x) => x.id === id)!.label), toolKey(id, preset)].filter(Boolean).join(" · ");
}

/** "Rectangle (R)", as the canvas's status line has it. */
export function toolStatus(id: Tool, preset: Preset, lasso = false): string {
  return `${toolName(id, preset, lasso).replace(" · ", " (")})`;
}

/** How long a tool button is held before its flyout opens. */
const HOLD_MS = 400;

const svg = (icon: ReactNode, size = 18) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
);

interface Entry { key: string; label: string; shortcut: string; icon: ReactNode; checked: boolean; pick: () => void }

interface ToolbarProps {
  /** Space draws the bar without names under the icons. */
  iconsOnly?: boolean;
  tool: Tool;
  selectShape: SelectShape;
  preset: Preset;
  onTool: (tool: Tool) => void;
  onSelectShape: (shape: SelectShape) => void;
  /** Left out where there is no glyph to add a part to. */
  onAddComponent?: () => void;
  /** Opens the Add menu from "More", where the bar has no Add button. */
  onAdd?: () => void;
  /** Back to typing text (SMO-463). */
  onText?: () => void;
  /** The glyph already has TrueType hints, so Simple mode keeps their tool. */
  hasTtHints?: boolean;
  /** Likewise for interpolation curves. */
  hasCurves?: boolean;
  /** Tool plug-ins (SMO-476), and the one that is picked. */
  pluginTools?: string[];
  pluginTool?: string | null;
  onPluginTool?: (name: string) => void;
  /** The zoom and View buttons, kept on the same bar. */
  extra: ReactNode;
}

export function EditToolbar({ tool, selectShape, preset, onTool, onSelectShape, onAddComponent, onAdd, onText, hasTtHints, hasCurves, pluginTools = [], pluginTool, onPluginTool, extra, iconsOnly }: ToolbarProps) {
  const [open, setOpen] = useState<string | null>(null);
  const simple = useSimpleMode();
  useSyncExternalStore(subscribePreset, ownKeys);
  const showKeys = useSyncExternalStore(subscribeHints, showKeysOn);
  /** A key in a button's corner; the button's name and title say it already. */
  const cap = (keys: string) => showKeys && keys && <kbd className="tool-cap" aria-hidden="true">{keys.replace("Shift+", "⇧")}</kbd>;
  const lasso = selectShape === "lasso";
  const entry = (id: Tool): Entry => ({
    key: id, label: t(TOOLS.find((x) => x.id === id)!.label), shortcut: toolKey(id, preset),
    icon: TOOLS.find((x) => x.id === id)!.icon, checked: tool === id && !(id === "select" && lasso) && !pluginTool,
    pick: () => { if (id === "select") onSelectShape("rect"); onTool(id); },
  });
  const groups: { id: string; label: string; entries: Entry[] }[] = [
    { id: "move", label: t("Move"), entries: [entry("select"), { key: "lasso", label: t("Lasso Select"), shortcut: "Shift+V", icon: LASSO_ICON, checked: tool === "select" && lasso && !pluginTool, pick: () => { onSelectShape("lasso"); onTool("select"); } }, entry("rotate"), entry("scale"), entry("hand")] },
    { id: "draw", label: t("Draw"), entries: [entry("pen"), entry("pencil")] },
    { id: "shape", label: t("Shape"), entries: [entry("rect"), entry("ellipse"), ...(onAddComponent ? [{ key: "component", label: t("Component…"), shortcut: "Ctrl+Shift+C", icon: COMPONENT_ICON, checked: false, pick: onAddComponent }] : [])] },
    { id: "cut", label: t("Cut"), entries: [entry("knife")] },
    { id: "measure", label: t("Measure"), entries: [entry("measure"), entry("annotate")] },
    { id: "more", label: t("More"), entries: [...pluginTools.map((name): Entry => ({ key: name, label: name, shortcut: "", icon: PLUGIN_ICON, checked: pluginTool === name, pick: () => onPluginTool?.(name) })), entry("pixel"), ...(["hoi", "tt"] as const).filter((id) => !simple || tool === id || (id === "tt" ? hasTtHints : hasCurves)).map(entry), entry("zoom"), ...(onAdd ? [{ key: "add", label: t("Add…"), shortcut: keysFor("add-anything", preset), icon: ADD_ICON, checked: false, pick: onAdd }] : [])] },
  ];
  // Each group button shows, and picks again, the tool last used from it.
  const [last, setLast] = useState<Record<string, string>>({});
  // Holding a button opens its flyout, so the click that ends the hold picks nothing.
  const hold = useRef<{ timer?: number; held: boolean }>({ held: false });
  const release = () => window.clearTimeout(hold.current.timer);
  useEffect(() => release, []);
  const press = (id: string, button: number) => {
    release();
    hold.current.held = false;
    if (button !== 0) return;
    hold.current.timer = window.setTimeout(() => { hold.current.held = true; setOpen(id); }, HOLD_MS);
  };
  return (
    <div className={`edit-toolbar${iconsOnly ? " is-icons" : ""}`} role="toolbar" aria-label={t("Tools")}>
      {open && <span className="tool-menu-scrim" onPointerDown={() => setOpen(null)} />}
      {groups.map((g) => {
        const active = g.entries.find((e) => e.checked);
        const shown = active ?? g.entries.find((e) => e.key === last[g.id]) ?? g.entries[0];
        const more = g.id === "more";
        const single = g.entries.length === 1;
        const pick = (e: Entry) => { setOpen(null); setLast((m) => ({ ...m, [g.id]: e.key })); e.pick(); };
        return (
          <Fragment key={g.id}>
          <span className="tool-group">
            <button type="button" className={`tool tool-main${active ? " is-selected" : ""}`} aria-pressed={!!active}
              title={more && !active ? g.label : [shown.label, shown.shortcut].filter(Boolean).join(" · ")} aria-label={more && !active ? g.label : shown.label}
              aria-haspopup={more && !active ? "menu" : undefined}
              onPointerDown={(e) => { if (!single) press(g.id, e.button); }}
              onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
              onClick={(e) => {
                // A key's click (no count) is never the end of a hold.
                const held = hold.current.held && e.detail > 0;
                hold.current.held = false;
                if (held) return;
                if (more && !active) { setOpen(open === g.id ? null : g.id); return; }
                pick(shown);
                clicked(`tool-${shown.key}`, shown.shortcut, e);
              }}
              onContextMenu={(e) => { e.preventDefault(); if (!single) setOpen(g.id); }}>
              {!(more && !active) && cap(shown.shortcut)}
              {svg(more && !active ? MORE_ICON : shown.icon)}
              <span className="tool-label">{g.label}</span>
            </button>
            {!single && (
              <button type="button" className="tool-caret" aria-haspopup="menu" aria-expanded={open === g.id}
                aria-label={t("More {group} tools", { group: g.label })} title={t("More {group} tools", { group: g.label })}
                onClick={() => setOpen(open === g.id ? null : g.id)}>▴</button>
            )}
            {open === g.id && (
              <div className="ctx-menu tool-flyout" role="menu" tabIndex={-1} aria-label={g.label}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(null); } }}>
                {g.entries.map((e, i) => (
                  <button key={e.key} type="button" role="menuitemradio" aria-checked={e.checked} ref={i === 0 ? focusFirst : undefined} onClick={(event) => { pick(e); clicked(`tool-${e.key}`, e.shortcut, event); }}>
                    {svg(e.icon, 14)}<span>{e.label}</span><span className="menu-shortcut">{e.shortcut}</span>
                  </button>
                ))}
              </div>
            )}
          </span>
          {g.id === "shape" && onText && (
            <span className="tool-group">
              <button type="button" className="tool tool-main" title={`${t("Text")} · T`} aria-label={t("Text")} onClick={onText}>
                {cap("T")}
                {svg(<path d="M5 6V4h14v2M12 4v16M9 20h6" />)}
                <span className="tool-label">{t("Text")}</span>
              </button>
            </span>
          )}
          </Fragment>
        );
      })}
      <span className="toolbar-sep" aria-hidden="true" />
      {extra}
    </div>
  );
}

/** A Show switch in the View popover. */
export interface ViewItem {
  id: string;
  group: "letter" | "helpers" | "behind" | "other";
  label: string;
  on: boolean;
  toggle: () => void;
}

interface ViewProps {
  onSelectionZoom?: () => void;
  /** With these, the popover is grouped and has the three presets (SMO-534). */
  presets?: ViewItem[];
  toggles: { id: ViewToggle; label: string; on: boolean }[];
  onToggle?: (id: ViewToggle) => void;
  showSidebar: boolean;
  onToggleSidebar?: () => void;
  showPreview: boolean;
  onTogglePreview?: () => void;
  zoom: number;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onActualSize?: () => void;
  onFullScreen?: () => void;
  /** More switches under Show. */
  children?: ReactNode;
}

/** The switches under the three columns, in the drawn order, and what the drawing leaves out. */
const OTHERS = ["snapBackground", "preview", "focus", "selectionSync"];
const UNDER_MORE = ["metricNames", "ascender", "neighbours", "sidebar"];

export function ViewControls({ toggles, onToggle, showSidebar, onToggleSidebar, showPreview, onTogglePreview, zoom, onZoom, onFit, onActualSize, onSelectionZoom, onFullScreen, presets, children }: ViewProps) {
  const [open, setOpen] = useState(false);
  // Esc closes the popover before the canvas sees it and drops the selection.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  const check = (label: string, on: boolean, change: () => void) => (
    <label key={label} className="check-row"><input type="checkbox" checked={on} onChange={change} /><span className="k-body">{label}</span></label>
  );
  const points = Math.round(zoom * 1000);
  return (
    <div className="view-controls">
      <fieldset className="zoom-control" aria-label={t("Zoom")}>
        <button type="button" className="icon-btn" aria-label={t("Zoom out")} title={t("Zoom out (Ctrl+−)")} onClick={() => onZoom(0.8)}>−</button>
        {/* The handbook's zoom value: the screen points at which 1000 font units are shown. */}
        <input key={points} className="zoom-value k-code" aria-label={t("Zoom in points")} title={t("The height in screen points at which 1000 font units are shown")} inputMode="numeric" defaultValue={points}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = String(points); e.currentTarget.blur(); } }}
          onBlur={(e) => {
            const to = Number(e.currentTarget.value.trim());
            if (to > 0 && zoom > 0 && Math.round(to) !== points) onZoom(to / 1000 / zoom);
            else e.currentTarget.value = String(points);
          }} />
        <button type="button" className="icon-btn" aria-label={t("Zoom in")} title={t("Zoom in (Ctrl+=)")} onClick={() => onZoom(1.25)}>+</button>
      </fieldset>
      <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t("View")} ▾</button>
      {open && <>
        <span className="tool-menu-scrim" onPointerDown={() => setOpen(false)} />
        {presets ? (
        <dialog open className="view-popover is-wide" aria-label={t("View")}>
          <div className="view-head">
            <span className="k-body-strong">{t("What to show")}</span>
            <Segmented label={t("View preset")} value={matchingPreset(presets.filter((i) => i.group !== "other")) ?? ""}
              onChange={(preset) => { for (const i of presets) if (preset && i.group !== "other" && i.on !== isPresetOn(preset, i.id)) i.toggle(); }}
              options={[{ value: "clean", label: t("Clean") }, { value: "drawing", label: t("Drawing") }, { value: "everything", label: t("Everything") }]} />
          </div>
          <div className="view-groups">
            {([["letter", t("Letter")], ["helpers", t("Helpers")], ["behind", t("Behind")]] as const).map(([group, title]) => (
              <fieldset key={group}><legend>{title}</legend>{presets.filter((i) => i.group === group && !UNDER_MORE.includes(i.id)).map((i) => check(i.label, i.on, i.toggle))}</fieldset>
            ))}
          </div>
          <div className="view-others">
            {OTHERS.flatMap((id) => presets.filter((i) => i.id === id)).map((i) => (
              <label key={i.id} className="view-switch"><span className="k-body">{i.label}</span><input type="checkbox" role="switch" className="switch" aria-checked={i.on} checked={i.on} onChange={i.toggle} /></label>
            ))}
          </div>
          <div className="view-zoom">
            <span className="k-caption muted">{t("Zoom")}</span>
            <button type="button" className="btn btn-secondary btn-sm" title={t("Fit glyph (Ctrl+0)")} onClick={onFit}>{t("Glyph")}</button>
            {onSelectionZoom && <button type="button" className="btn btn-secondary btn-sm" onClick={onSelectionZoom}>{t("Selection")}</button>}
            <button type="button" className="btn btn-secondary btn-sm" title={t("Actual Size")} onClick={onActualSize}>100%</button>
            {onFullScreen && <button type="button" className="btn btn-secondary btn-sm" onClick={onFullScreen}>{t("Full screen")}</button>}
          </div>
          <details className="view-more">
            <summary>{t("More")}</summary>
            {UNDER_MORE.flatMap((id) => presets.filter((i) => i.id === id)).map((i) => check(i.label, i.on, i.toggle))}
          </details>
        </dialog>
        ) : (
        <dialog open className="view-popover" aria-label={t("View")}>
          <span className="k-body-strong">{t("Show")}</span>
          {onToggle && toggles.map((x) => check(x.label, x.on, () => onToggle(x.id)))}
          {onToggleSidebar && check(t("Side panels"), showSidebar, onToggleSidebar)}
          {onTogglePreview && check(t("Preview strip"), showPreview, onTogglePreview)}
          {children}
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" title={t("Fit glyph (Ctrl+0)")} onClick={onFit}>{t("Zoom to fit")}</button>
            {onActualSize && <button type="button" className="btn btn-secondary btn-sm" onClick={onActualSize}>{t("Actual Size")}</button>}
          </div>
        </dialog>
        )}
      </>}
    </div>
  );
}
