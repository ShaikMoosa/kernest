import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { attachCursive, cursiveReach } from "../lib/cursive";
import { backend, type DocStatus, type FeaturesView, type FontInfo, type KernDirection, type KernMode, type Location, type MetricName, type Milestone, type ShapedView, type TextDirection, type TextItem, type TextLayout } from "../lib/backend";
import { t } from "../lib/i18n";
import { locationToDesign } from "../lib/axisMap";
import { ColorGlyph } from "./ColorGlyph";
import { TextGlyphList } from "./TextGlyphList";
import { useZoomKeys, ZOOM_FACTOR } from "../lib/useZoomKeys";
import { LeftRail } from "./LeftRail";
import { wrapRows } from "../lib/onboarding";
import { allSamples, loadGroups, onSamplesChanged, stepSample } from "../lib/samples";
import { SAMPLE_COMMAND } from "../lib/sampleCommands";
import { SamplePicker } from "./SamplePicker";
import { firstStrongRtl, visualOrder } from "../lib/bidi";
import { kernBar, loadKerningPreview, saveKerningPreview, withKerning, type KerningPreview } from "../lib/kerningPreview";
import { SHORTCUT_ACTIONS, effectiveShortcut, findTextShortcut } from "../lib/shortcuts";
import { formatDistance, loadMeasureLine, measureSpans, saveMeasureLine } from "../lib/measureLine";
import { glyphText, groupMates, pairGroups, placeAround } from "../lib/lineEdit";
import type { LineText } from "./LineTab";
import { useNewLayout } from "../lib/mode";
import { PairsToCheck, useUnkerned, type CheckPair } from "./PairsToCheck";
import { SuggestedSpacing } from "./SuggestedSpacing";
import { Segmented } from "./ui/Segmented";
import { EditToolbar, ViewControls, type Tool } from "./EditToolbar";
import { loadPreset, subscribePreset } from "../lib/preset";
import { useShownVersion } from "../lib/useShownVersion";

const FIRST_TEXT = allSamples(loadGroups())[0] ?? "";
const MISSING_WIDTH = 500;
/** Pixels at each side of a letter where a press kerns instead of moving it. */
const GRAB_EDGE = 10;
/** The search field of the glyph list on screen. */
function focusListSearch() {
  const field = document.querySelector<HTMLInputElement>(".tab-panel:not([hidden]) .text-glyphs input");
  field?.focus();
}
/** The new layout's spacing strings, beside the typed words (SMO-536). */
const SPACING_STRINGS = ["nnonn", "HHOHH"];
const SIDE_INSET = 5;
const PREVIEWS: { id: KerningPreview; label: string }[] = [
  { id: "off", label: "No kerning" },
  { id: "on", label: "Show kerning" },
  { id: "locked", label: "Kerning, spacing locked" },
];
const DIRECTIONS: { id: TextDirection; label: string; title: string; shortcut: string; icon: string }[] = [
  { id: "ltr", label: "Left to right", title: "Left to right", shortcut: "text-ltr", icon: "M3 6h11M3 11h7M3 16h11M15 11h6M18 8l3 3-3 3" },
  { id: "rtl", label: "Right to left", title: "Right to left", shortcut: "text-rtl", icon: "M10 6h11M14 11h7M10 16h11M3 11h6M6 8l-3 3 3 3" },
  { id: "vertical", label: "Vertical", title: "Vertical, top to bottom", shortcut: "text-vertical", icon: "M18 3v11M13 3v7M8 3v11M13 15v6M10 18l3 3 3-3" },
];

type Glyph = Extract<TextItem, { type: "glyph" }>;
interface Cursor { line: number; pos: number }
/** What the pointer is dragging on the canvas, with the change so far in font units. */
type Drag = { kind: "kern"; line: number; index: number; delta: number } | { kind: "lsb" | "rsb" | "shift"; name: string; delta: number };

/** The line with the value being dragged already applied, so the letters follow the pointer. */
function dragged(line: TextItem[], li: number, drag: Drag): TextItem[] {
  return line.map((it, i) => {
    if (it.type !== "glyph") return it;
    if (drag.kind === "kern") return drag.line === li && drag.index === i ? { ...it, kern: it.kern + drag.delta } : it;
    // A shifted letter keeps its width: one side gains what the other loses.
    if (drag.kind === "shift") return it.name === drag.name && it.lsb !== null && it.rsb !== null ? { ...it, lsb: it.lsb + drag.delta, rsb: it.rsb - drag.delta } : it;
    if (it.name !== drag.name || it[drag.kind] === null) return it;
    return { ...it, width: it.width + drag.delta, [drag.kind]: it[drag.kind]! + drag.delta };
  });
}

/** One item to place: advances and offsets in font units. */
interface GeomItem { adv: number; kern: number; rtl: boolean; vAdv: number; xOff: number; yOff: number }
interface Box { x: number; y: number; w: number; h: number }
/** A placed item: where its glyph origin goes and the box it occupies, in pixels. */
interface Placed { ox: number; oy: number; box: Box }
interface Caret { x1: number; y1: number; x2: number; y2: number }
/** A line (a column in vertical text): cells and carets by logical index. */
interface Row { cells: Placed[]; carets: Caret[]; base: number; start: number; end: number }

/**
 * Lays rows out in the writing direction. Horizontal rows run left to right, or end at
 * the right edge in a right-to-left paragraph, reordered by `visualOrder` unless
 * `ordered` (shaped glyphs come in visual order); kerning sits on the side of the
 * glyph's direction. Vertical rows are columns from right to left, top to bottom.
 */
function layoutRows(lines: GeomItem[][], g: { scale: number; pad: number; asc: number; desc: number; lineH: number; vertical: boolean; paraRtl: boolean; ordered: boolean; minLen: number; rise?: number; drop?: number }): { rows: Row[]; width: number; height: number } {
  const s = g.scale;
  const len = (ln: GeomItem[]) => ln.reduce((n, it) => n + (g.vertical ? it.vAdv : it.adv + it.kern), 0) * s;
  const longest = Math.max(g.minLen, ...lines.map(len));
  const across = g.lineH * s;
  if (g.vertical) {
    const width = Math.max(400, lines.length * across + 2 * g.pad);
    const rows = lines.map((ln): Row => {
      const li = lines.indexOf(ln);
      const cx = width - g.pad - (li + 0.5) * across;
      const caret = (y: number): Caret => ({ x1: cx - across * 0.42, x2: cx + across * 0.42, y1: y, y2: y });
      let pen = g.pad;
      const cells: Placed[] = [];
      const carets: Caret[] = [];
      for (const it of ln) {
        carets.push(caret(pen));
        const w = (it.adv || g.lineH * 0.8) * s;
        cells.push({ ox: cx + it.xOff * s, oy: pen - it.yOff * s, box: { x: cx - w / 2, y: pen, w, h: it.vAdv * s } });
        pen += it.vAdv * s;
      }
      carets.push(caret(pen));
      return { cells, carets, base: cx, start: g.pad, end: pen };
    });
    return { rows, width, height: longest + 2 * g.pad };
  }
  const width = longest + 2 * g.pad;
  // Room for cursive chains that climb above or hang below the usual line.
  const rise = g.rise ?? 0, drop = g.drop ?? 0;
  const step = g.lineH + rise + drop;
  const rows = lines.map((ln, li): Row => {
    const by = g.pad + (li * step + rise + g.asc * 1.1) * s;
    const start = g.paraRtl ? width - g.pad - len(ln) : g.pad;
    let x = start;
    const order = g.ordered ? ln.map((_, i) => i) : visualOrder(ln.map((it) => it.rtl), g.paraRtl);
    const cells: Placed[] = new Array(ln.length);
    for (const i of order) {
      const it = ln[i];
      if (it.rtl) x += it.kern * s;
      cells[i] = { ox: x + it.xOff * s, oy: by - it.yOff * s, box: { x, y: by - g.asc * s, w: it.adv * s, h: (g.asc - g.desc) * s } };
      x += it.adv * s;
      if (!it.rtl) x += it.kern * s;
    }
    // The leading edge is the left one for left-to-right glyphs, the right one otherwise.
    const edge = (i: number, leading: boolean) => { const b = cells[i].box; return ln[i].rtl === leading ? b.x + b.w : b.x; };
    const y1 = by - g.asc * 1.05 * s, y2 = by - g.desc * 1.05 * s;
    const carets = Array.from({ length: ln.length + 1 }, (_, p): Caret => {
      const cx = ln.length === 0 ? start : p < ln.length && (p === 0 || ln[p].rtl === ln[p - 1].rtl) ? edge(p, true) : edge(p - 1, false);
      return { x1: cx, x2: cx, y1, y2 };
    });
    return { cells, carets, base: by, start, end: x };
  });
  const height = lines.length ? g.pad + ((lines.length - 1) * step + rise + g.asc * 1.1) * s + (drop - g.desc * 1.2) * s + g.pad : 400;
  return { rows, width, height };
}

function NumField({ label, short, value, title, disabled, onCommit }: { short?: string; label: string; value: number | null; title?: string; disabled?: boolean; onCommit: (v: number) => void }) {
  const shown = value === null ? "" : String(Math.round(value));
  const [text, setText] = useState(shown);
  // The text that was turned down; typing something else clears the message.
  const [rejected, setRejected] = useState<string | null>(null);
  const invalid = rejected === text;
  useEffect(() => setText(shown), [shown]);
  const commit = (raw: string) => {
    const v = Number(raw.trim().replace("−", "-") || "0");
    if (!Number.isFinite(v)) return setRejected(raw);
    if (raw === shown) return setText(shown);
    onCommit(v);
  };
  return (
    <label className="info-field" title={title}>
      <span className="k-caption muted" aria-hidden={short ? true : undefined}>{short ?? label}</span>
      <input className="metric-input" aria-label={short ? label : undefined} value={text} disabled={disabled} placeholder="—" aria-invalid={invalid || undefined} onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(shown); setRejected(null); }
        }} />
      {invalid && <span className="k-caption field-error" role="alert">{t("Enter a number, such as 40 or -40.")}</span>}
    </label>
  );
}

function GroupField({ label, value, disabled, onCommit }: { label: string; value: string | null; disabled?: boolean; onCommit: (v: string | null) => void }) {
  const shown = value ?? "";
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <label className="info-field">
      <span className="k-caption muted">{label}</span>
      <input className="metric-input group-input" value={text} disabled={disabled} placeholder={t("none")} onChange={(e) => setText(e.target.value)}
        onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== shown) onCommit(v || null); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(shown); (e.target as HTMLInputElement).blur(); }
        }} />
    </label>
  );
}

/** The part of a box no neighbour covers: negative kerning makes boxes overlap. */
function ownSpan(box: Box, cells: Placed[]): Box {
  let from = box.x, to = box.x + box.w;
  for (const { box: other } of cells) {
    if (other.x < box.x) from = Math.max(from, other.x + other.w);
    else if (other.x > box.x) to = Math.min(to, other.x);
  }
  return { ...box, x: from, w: Math.max(0, to - from) };
}

/**
 * A glyph's width, with its sidebearings under it, above its box. A tick at each
 * edge keeps neighbours' numbers apart, and numbers wider than the box are left
 * out (the inspector shows them).
 */
function LineMetrics({ box, lsb, width, rsb, below }: { box: Box; lsb: number | null; width: number; rsb: number | null; below?: boolean }) {
  // About the width of a 12 px digit.
  const room = (...values: (number | null)[]) => values.map((v) => (v === null ? 0 : String(Math.round(v)).length * 7)).reduce((a, b) => a + b, 0);
  const sides = room(lsb, rsb) + 3 * SIDE_INSET <= box.w;
  return (
    <g className="line-metrics">
      {[box.x, box.x + box.w].map((x, i) => <line key={i} x1={x} x2={x} y1={below ? box.y + box.h : box.y - 16} y2={below ? box.y + box.h + 32 : box.y} />)}
      {room(width) + 2 <= box.w && <text x={box.x + box.w / 2} y={below ? box.y + box.h + 14 : box.y - 18} textAnchor="middle">{Math.round(width)}</text>}
      {sides && lsb !== null && <text x={box.x + SIDE_INSET} y={below ? box.y + box.h + 30 : box.y - 4}>{Math.round(lsb)}</text>}
      {sides && rsb !== null && <text x={box.x + box.w - SIDE_INSET} y={below ? box.y + box.h + 30 : box.y - 4} textAnchor="end">{Math.round(rsb)}</text>}
    </g>
  );
}

function ApplyChoice({ name, choice, checked, onPick }: { name: string; choice: { label: string; note: string }; checked: boolean; onPick: () => void }) {
  return (
    <label className={`choice-card${checked ? " is-selected" : ""}`}>
      <input type="radio" name={name} checked={checked} onChange={onPick} />
      <span className="k-body">{choice.label}</span>
      <span className="k-caption muted">{choice.note}</span>
    </label>
  );
}

interface Props {
  /** A group changed here: the glyph list the app holds is out of date. */
  onRegrouped?: (status: DocStatus) => void;
  /** The new layout's panel links. */
  onOpenPairs?: () => void;
  onHelp?: () => void;
  /** The new layout's Words / Pairs switch, first in the bar. */
  modes?: React.ReactNode;
  masterId: string;
  /** Bumped by the app after any change to the font, so the layout refreshes. */
  version: number;
  active: boolean;
  /** The glyph edited in place (SMO-463), or null while typing. */
  editing: LineText["editing"];
  onEdit: LineText["onEdit"];
  onPlaced: LineText["onPlaced"];
  /** What the tab starts with, when it was opened for a glyph. */
  startText?: string;
  /** The font's glyphs and their kerning groups, for Show Group Members. */
  glyphs?: { name: string; leftGroup: string | null; rightGroup: string | null }[];
  onChanged: (status: DocStatus) => void;
  onError: (e: unknown) => void;
  onOpenGlyph: (name: string) => void;
  /** Opens the Kerning window with this pair selected (a click on a kerning bar). */
  onOpenKerning?: (left: string, right: string, direction: KernDirection) => void;
  textWidth?: number;
  /** Follow the writing direction of the text's first letter (Appearance setting). */
  autoDirection?: boolean;
  onMilestone?: (milestone: Milestone) => void;
  /** The tab's title follows the sample text. */
  onTitle?: (title: string) => void;
  /** Rebound shortcuts from Settings › Shortcuts (action id → keys). */
  shortcuts?: Record<string, string>;
}

const NO_OVERRIDES: Record<string, string> = {};

/** The language tags the font's feature code has rules for. */
export function languagesIn(view: FeaturesView): string[] {
  const code = `${view.text}\n${view.generated}`;
  const found = [...code.matchAll(/^\s*language(?:system\s+[A-Za-z0-9]{4})?\s+([A-Z0-9]{2,4})\b/gm)].map((m) => m[1]);
  return [...new Set(found)].filter((tag) => tag !== "dflt").sort();
}

/** S06 · Text view for spacing and kerning. */
export function TextView({ masterId, version: fontVersion, active, editing, onEdit, onPlaced, startText, glyphs = [], onChanged, onError, onOpenGlyph, onOpenKerning, textWidth = 16000, autoDirection = true, onMilestone, onTitle, shortcuts = NO_OVERRIDES, modes, onOpenPairs, onHelp, onRegrouped }: Props) {
  const version = useShownVersion(fontVersion, active);
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  const [text, setText] = useState(startText ?? FIRST_TEXT);
  const inputRef = useRef<HTMLInputElement>(null);
  const newLayout = useNewLayout();
  // What "Words" brings back after a spacing string.
  const words = useRef(FIRST_TEXT);
  const spaceWith = (to: string | null) => {
    if (!SPACING_STRINGS.includes(text)) words.current = text;
    setText(to ?? words.current);
  };
  const [showMates, setShowMates] = useState(false);
  const [mates, setMates] = useState<Record<string, { svg: string; width: number }>>({});
  const [sampleGroups, setSampleGroups] = useState(loadGroups);
  useEffect(() => onSamplesChanged(() => setSampleGroups(loadGroups())), []);
  const samples = useMemo(() => allSamples(sampleGroups), [sampleGroups]);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!active) return;
    const on = (e: Event) => {
      const step = (e as CustomEvent<number>).detail;
      if (step === 0) setPicking(true);
      else setText((old) => stepSample(allSamples(loadGroups()), old, step));
    };
    window.addEventListener(SAMPLE_COMMAND, on);
    return () => window.removeEventListener(SAMPLE_COMMAND, on);
  }, [active]);
  useEffect(() => { onTitle?.(text.trim()); }, [text, onTitle]);
  // The tab's writing direction (session state, per tab).
  const [direction, setDirection] = useState<TextDirection>("ltr");
  const vertical = direction === "vertical";
  const paraRtl = direction === "rtl";
  // Typing right-to-left text switches the tab to right to left, and back.
  useEffect(() => {
    if (!autoDirection) return;
    const rtl = firstStrongRtl(text);
    if (rtl !== null) setDirection((d) => (d === "vertical" ? d : rtl ? "rtl" : "ltr"));
  }, [text, autoDirection]);
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [rawLayout, setLayout] = useState<TextLayout | null>(null);
  // Kerning preview: off sets the text without kerning; locked keeps spacing fixed.
  const [kernPreview, setKernPreview] = useState<KerningPreview>(loadKerningPreview);
  useEffect(() => saveKerningPreview(kernPreview), [kernPreview]);
  const kernOff = kernPreview === "off";
  const spacingLocked = kernPreview === "locked";
  // The setting is in 1/1000 em; advances are in font units, so scale by the UPM.
  const wrapWidth = textWidth / 1000 * (info?.unitsPerEm ?? 1000);
  const settled = useMemo(() => {
    if (!rawLayout) return null;
    const em = rawLayout.metrics.ascender - rawLayout.metrics.descender;
    const lines = kernOff ? rawLayout.lines.map((l) => l.map((it) => (it.type === "glyph" ? { ...it, kern: 0 } : it))) : rawLayout.lines;
    const advance = vertical
      ? (item: TextItem) => (item.type === "glyph" ? item.vAdvance + item.kern : em)
      : (item: TextItem) => (item.type === "glyph" ? item.width + item.kern : MISSING_WIDTH);
    return { ...rawLayout, lines: wrapRows(lines, wrapWidth, advance) };
  }, [rawLayout, wrapWidth, vertical, kernOff]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const layout = useMemo(() => (settled && drag ? { ...settled, lines: settled.lines.map((ln, li) => dragged(ln, li, drag)) } : settled), [settled, drag]);
  const [size, setSize] = useState(newLayout ? 240 : 140);
  const resize = (factor: number) => setSize((s) => Math.round(Math.min(1000, Math.max(24, s * factor))));
  const zoomRef = useZoomKeys((step) => (step ? resize(ZOOM_FACTOR ** step) : setSize(newLayout ? 240 : 140)), { enabled: active && !editing });
  // The new layout tucks the glyph list away until it is asked for (SMO-536).
  const [listOpen, setListOpen] = useState(() => localStorage.getItem("kernest.wordsGlyphs") === "1");
  const showList = (on: boolean) => { localStorage.setItem("kernest.wordsGlyphs", on ? "1" : "0"); setListOpen(on); };
  useEffect(() => {
    if (!active || !newLayout || listOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      setListOpen(true);
      requestAnimationFrame(focusListSearch);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, newLayout, listOpen]);
  const [cursor, setCursor] = useState<Cursor>({ line: 0, pos: 1 });
  const line = layout?.lines[cursor.line] ?? [];
  const before = line[cursor.pos - 1];
  const after = line[cursor.pos];
  const pair = before?.type === "glyph" && after?.type === "glyph" ? { left: before, right: after } : null;
  // The kerning table a pair belongs to: the direction its glyphs run in.
  const along = (g: { rtl: boolean }) => (vertical ? "vertical" : g.rtl ? "rtl" : "ltr");
  // "Apply to" belongs to one pair: moving on goes back to the whole group.
  const pairKey = pair ? `${pair.left.name} ${pair.right.name}` : "";
  const [choice, setChoice] = useState<{ pair: string; mode: KernMode }>({ pair: "", mode: "group" });
  const mode = choice.pair === pairKey ? choice.mode : "group";
  const applyName = useId();
  const [showMetrics, setShowMetrics] = useState(true);
  // SMO-37 · The measurement line: distances to the outline at one height, across the text.
  const [measureLn, setMeasureLn] = useState(loadMeasureLine);
  useEffect(() => saveMeasureLine(measureLn.show, measureLn.height), [measureLn]);
  const [crossings, setCrossings] = useState<Record<string, number[]>>({});
  const svgRef = useRef<SVGSVGElement>(null);
  const chain = useRef(Promise.resolve());
  const latest = useRef({ layout, cursor, mode, direction, kernOff, shortcuts, previewing: false, shapeOn: false });
  latest.current = { layout, cursor, mode, direction, kernOff, shortcuts, previewing: latest.current?.previewing ?? false, shapeOn: latest.current?.shapeOn ?? false };
  // A short note in the status bar after a keyboard edit (the new value, or why nothing changed).
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showFlash = useCallback((msg: string) => {
    setFlash(msg);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 2500);
  }, []);
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  const keysOf = (id: string) => {
    const a = SHORTCUT_ACTIONS.find((x) => x.id === id);
    return a ? effectiveShortcut(a, shortcuts) : "";
  };

  // "" = the current master; "i:<name>" = an instance; "custom" = the sliders below.
  const [preview, setPreview] = useState("");
  const [custom, setCustom] = useState<Location>({});
  useEffect(() => { backend.fontInfo().then(setInfo, () => setInfo(null)); }, [version]);
  const location: Location | undefined = useMemo(() => {
    // The sliders hold user values; drawing takes design coordinates.
    if (preview === "custom") return info ? locationToDesign(info.axes, custom) : undefined;
    if (preview.startsWith("i:")) return info?.instances.find((i) => i.name === preview.slice(2))?.location;
    return undefined;
  }, [preview, custom, info]);
  // Fall back to the current master if the previewed instance or design space went away (e.g. undo).
  useEffect(() => {
    if (!info) return;
    if (preview === "custom" && (info.axes.length === 0 || info.masters.length < 2)) setPreview("");
    if (preview.startsWith("i:") && !info.instances.some((i) => i.name === preview.slice(2))) setPreview("");
  }, [info, preview]);
  const previewing = location !== undefined;
  latest.current.previewing = previewing;

  // ---------- Preview panel: the text in every master ----------
  const [panelOpen, setPanelOpen] = useState(() => { try { return localStorage.getItem("kernest.textPreviewPanel") !== "0"; } catch { return true; } });
  const [panelSize, setPanelSize] = useState(36);
  const [panelLayouts, setPanelLayouts] = useState<{ id: string; name: string; layout: TextLayout }[]>([]);
  // The panel runs horizontally; vertical tabs preview left to right.
  const panelDirection: TextDirection = paraRtl ? "rtl" : "ltr";
  useEffect(() => { try { localStorage.setItem("kernest.textPreviewPanel", panelOpen ? "1" : "0"); } catch { /* a convenience only */ } }, [panelOpen]);
  useEffect(() => {
    if (!panelOpen || !info) return;
    let live = true;
    const id = setTimeout(() => {
      Promise.all(info.masters.map((m) => backend.textLayout(text, m.id, undefined, panelDirection).then((layout) => ({ id: m.id, name: m.name, layout }))))
        .then((rows) => { if (live) setPanelLayouts(rows); }, () => {});
    }, 200);
    return () => { live = false; clearTimeout(id); };
  }, [panelOpen, info, text, version, panelDirection]);

  // ---------- Feature preview ----------
  const [featView, setFeatView] = useState<FeaturesView | null>(null);
  // Localized forms: the OpenType language the preview is shaped in ("" is the default).
  const [language, setLanguage] = useState("");
  const [featOpen, setFeatOpen] = useState(false);
  const [shapeOn, setShapeOn] = useState(false);
  // Only the tags the user flipped; the rest follow what's in the font.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [rawShaped, setShaped] = useState<ShapedView | null>(null);
  const shaped = useMemo(() => {
    if (!rawShaped) return null;
    if (vertical) return { ...rawShaped, lines: wrapRows(rawShaped.lines, wrapWidth, (glyph) => -glyph.yAdvance, (glyph) => glyph.cluster) };
    // Shaped lines come in visual order: wrap a right-to-left line from its right end.
    if (paraRtl) return { ...rawShaped, lines: rawShaped.lines.flatMap((line) => wrapRows([[...line].reverse()], wrapWidth, (glyph) => glyph.advance, (glyph) => glyph.cluster).map((row) => row.reverse())) };
    return { ...rawShaped, lines: wrapRows(rawShaped.lines, wrapWidth, (glyph) => glyph.advance, (glyph) => glyph.cluster) };
  }, [rawShaped, wrapWidth, vertical, paraRtl]);
  latest.current.shapeOn = shapeOn;
  const featRef = useRef<HTMLDivElement>(null);
  useEffect(() => { backend.features().then(setFeatView, () => setFeatView(null)); }, [version]);
  useEffect(() => {
    if (!featOpen) return;
    const close = (e: MouseEvent) => { if (!featRef.current?.contains(e.target as Node)) setFeatOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setFeatOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [featOpen]);
  const featTags = useMemo(() => featView ? [...new Set([...featView.available, ...featView.handwritten])].sort() : [], [featView]);
  // aalt only lists alternates for glyph palettes; text never applies it unasked.
  const featChecked = (tag: string) => overrides[tag] ?? (tag !== "aalt" && (featView?.automatic.includes(tag) || featView?.handwritten.includes(tag) || false));
  // Explicit on/off per tag so default-on features like liga can be switched off too.
  const featSettings = useMemo(() => withKerning(featTags.map((tag) => `${tag}=${featChecked(tag) ? 1 : 0}`), kernPreview), [featTags, overrides, featView, kernPreview]);

  const reload = useCallback(() => backend.textLayout(text, masterId, location, direction).then(result => { setLayout(result); setDrag(null); if (preview.startsWith("i:")) onMilestone?.("instance"); }, onError), [text, masterId, location, direction, preview, onMilestone, onError]);
  // One at a time, and only the latest: compiling a large font takes long enough for
  // several requests to go out of date while it runs.
  const shaping = useRef(Promise.resolve());
  const wanted = useRef(0);
  const reloadShaped = useCallback(() => {
    const asked = ++wanted.current;
    shaping.current = shaping.current.then(() => {
      if (asked !== wanted.current) return;
      return backend.shapeText(text, masterId, location, featSettings, direction, language || undefined).then(result => { setShaped(result); if (preview.startsWith("i:")) onMilestone?.("instance"); }, onError);
    });
  }, [text, masterId, location, featSettings, direction, language, preview, onMilestone, onError]);
  useEffect(() => {
    if (!shapeOn) { reload(); return; }
    // Shaping compiles a preview font; don't do it on every keystroke.
    const id = setTimeout(reloadShaped, 250);
    return () => clearTimeout(id);
  }, [reload, reloadShaped, version, shapeOn]);

  // Keep the cursor inside the text.
  useEffect(() => {
    if (!layout) return;
    setCursor((c) => {
      const line = Math.min(c.line, layout.lines.length - 1);
      return { line, pos: Math.min(c.pos, layout.lines[line]?.length ?? 0) };
    });
  }, [layout]);

  const run = useCallback((task: () => Promise<DocStatus>, milestone?: Milestone) => {
    if (latest.current.previewing) return onError(t("Spacing edits apply to a master. Set the preview back to “Current master” to edit."));
    chain.current = chain.current.then(async () => {
      try {
        onChanged(await task());
        if (milestone) onMilestone?.(milestone);
        await reload();
      } catch (e) {
        setDrag(null);
        onError(e);
      }
    });
  }, [onChanged, onError, reload, onMilestone]);

  /**
   * Sets the kerning of (left, right). In Group mode the pair that currently applies
   * is edited (or a group pair created); exception modes always write that exception.
   */
  const kern = useCallback((left: Glyph, right: Glyph, value: (current: number) => number) => {
    const m = latest.current.mode;
    run(async () => {
      const direction = vertical ? "vertical" : left.rtl ? "rtl" : "ltr";
      if (m === "group" && left.kernLeft && left.kernRight) return backend.setKerningPair(masterId, left.kernLeft, left.kernRight, value(left.kern), direction);
      return (await backend.setGlyphKerning(masterId, left.name, right.name, m, value(left.kern), direction)).status;
    }, "kerned");
  }, [masterId, run, vertical]);

  /** Follows the pointer sideways and commits the change on release; Escape cancels. */
  function startDrag(e: React.MouseEvent, sign: number, preview: (delta: number) => Drag, commit: (delta: number) => void) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    let delta = 0, moved = false;
    const move = (ev: MouseEvent) => {
      moved = moved || Math.abs(ev.clientX - x0) >= 4;
      if (!moved) return;
      delta = Math.round(((ev.clientX - x0) * sign) / scale);
      setDrag(preview(delta));
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("keydown", escape);
    };
    const up = () => { stop(); if (delta !== 0) commit(delta); else setDrag(null); };
    const escape = (ev: KeyboardEvent) => { if (ev.key === "Escape") { stop(); setDrag(null); } };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    window.addEventListener("keydown", escape);
  }
  /** Drags the kerning between the glyph at `index` and the one after it. */
  function dragKern(e: React.MouseEvent, li: number, index: number) {
    const ln = layout?.lines[li];
    const left = ln?.[index], right = ln?.[index + 1];
    if (vertical || kernOff || previewing || left?.type !== "glyph" || right?.type !== "glyph") return;
    const start = left.kern;
    startDrag(e, left.rtl ? -1 : 1, (delta) => ({ kind: "kern", line: li, index, delta }), (delta) => kern(left, right, () => start + delta));
  }
  /** Drags a letter between its neighbours: its width stays, its sides trade. */
  function dragShift(e: React.MouseEvent, g: Glyph) {
    if (previewing || spacingLocked || g.lsb === null) return;
    const linked = g.metricsKeys?.left ?? g.metricsKeys?.right ?? g.metricsKeys?.width;
    if (linked) return showFlash(t("{glyph} is linked to “{key}” by a metrics key. Change or remove the key in the glyph's info to space it here.", { glyph: g.name, key: linked }));
    startDrag(e, 1, (delta) => ({ kind: "shift", name: g.name, delta }), (delta) => run(async () => (await backend.setMetric(g.name, masterId, "shift", delta)).status, "spaced"));
  }
  /** Drags one side of a glyph to change that sidebearing. */
  function dragSide(e: React.MouseEvent, g: Glyph, side: "lsb" | "rsb") {
    const start = g[side];
    if (start === null) return;
    const linked = side === "lsb" ? g.metricsKeys?.left ?? g.metricsKeys?.width : g.metricsKeys?.right ?? g.metricsKeys?.width;
    if (linked) return showFlash(t("{glyph} is linked to “{key}” by a metrics key. Change or remove the key in the glyph's info to space it here.", { glyph: g.name, key: linked }));
    startDrag(e, side === "lsb" ? -1 : 1, (delta) => ({ kind: side, name: g.name, delta }), (delta) => setMetric(g.name, side, start + delta));
  }

  const setMetric = (glyph: string, metric: MetricName, v: number) => run(async () => (await backend.setMetric(glyph, masterId, metric, v)).status, "spaced");
  const setVertical = (glyph: string, which: "advance" | "origin" | "tsb" | "bsb", v: number) => run(() => backend.setVerticalMetric(glyph, masterId, which, v), "spaced");
  const setGroups = (glyph: string, l: string | null, r: string | null) => run(async () => {
    const status = await backend.setGlyphGroups(glyph, l, r);
    onRegrouped?.(status);
    return status;
  });
  const setVerticalGroups = (glyph: string, top: string | null, bottom: string | null) => run(() => backend.setGlyphVerticalGroups(glyph, top, bottom));

  // ---------- Geometry ----------

  const metrics = layout?.metrics;
  const scale = size / 1000;
  const pad = 32;
  const minLen = textWidth * scale;
  const asc = metrics?.ascender ?? 800;
  const desc = metrics?.descender ?? -200;
  // "EditView Line Height", else a quarter more than the font's height.
  const lineH = layout?.lineHeight ?? (asc - desc) * 1.25;
  const geom = useMemo(() => {
    // Right-to-left glyphs join by their entry and exit anchors.
    const joined = (layout?.lines ?? []).map((line) => (vertical ? null : attachCursive(line.map((it) => (it.type === "glyph" ? it : null)))));
    const items = (layout?.lines ?? []).map((line, li) => line.map((it, i): GeomItem => {
      const em = asc - desc;
      if (it.type === "missing") return { adv: MISSING_WIDTH, kern: 0, rtl: it.rtl, vAdv: em, xOff: vertical ? -MISSING_WIDTH / 2 : 0, yOff: vertical ? -asc : 0 };
      const at = joined[li]?.[i];
      return { adv: at?.adv ?? it.width, kern: vertical ? 0 : it.kern, rtl: it.rtl, vAdv: it.vAdvance + (vertical ? it.kern : 0), xOff: at?.dx ?? -it.width / 2, yOff: at?.dy ?? -it.vOrigin };
    }));
    return layoutRows(items, { scale, pad, asc, desc, lineH, vertical, paraRtl, ordered: false, minLen, ...cursiveReach(joined.map((line) => line ?? [])) });
  }, [layout, scale, asc, desc, lineH, vertical, paraRtl, minLen]);

  // The measurement line (SMO-37): crossings at its height for each glyph in the text,
  // from the current master. It's off in vertical text, Shape preview and while
  // previewing another location, where the master's numbers wouldn't match.
  const measureY = measureLn.height ?? Math.round((metrics?.xHeight ?? 500) / 2);
  const measuring = measureLn.show && !vertical && !shapeOn && !previewing;
  useEffect(() => {
    if (!measuring || !layout) { setCrossings({}); return; }
    const names = [...new Set(layout.lines.flatMap((l) => l.flatMap((it) => (it.type === "glyph" ? [it.name] : []))))];
    if (names.length === 0) { setCrossings({}); return; }
    let live = true;
    const id = setTimeout(() => {
      backend.measureTextLine(names, masterId, measureY).then((rows) => {
        if (live) setCrossings(Object.fromEntries(names.map((n, i) => [n, rows[i] ?? []])));
      }, () => { if (live) setCrossings({}); });
    }, 30);
    return () => { live = false; clearTimeout(id); };
  }, [measuring, layout, masterId, measureY, version]);
  /** Drags the measurement line's height from its grip; `base` is that row's baseline. */
  const startMeasureDrag = (e: React.MouseEvent, base: number) => {
    e.stopPropagation();
    e.preventDefault();
    const r = svgRef.current!.getBoundingClientRect();
    const at = (clientY: number) => Math.round(Math.min(asc + 200, Math.max(desc - 200, (base - (clientY - r.top)) / scale)));
    const move = (ev: MouseEvent) => setMeasureLn((m) => ({ ...m, height: at(ev.clientY) }));
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Shaped preview geometry: advances and offsets come from the shaper, not kerning.
  const showShaped = shapeOn && shaped !== null;
  const sMetrics = shaped?.metrics;
  const sAsc = sMetrics?.ascender ?? 800;
  const sDesc = sMetrics?.descender ?? -200;
  const sGeom = useMemo(() => layoutRows((shaped?.lines ?? []).map((line) => line.map((g): GeomItem => ({
    adv: g.advance, kern: 0, rtl: false, vAdv: -g.yAdvance, xOff: g.xOffset, yOff: g.yOffset,
  }))), { scale, pad, asc: sAsc, desc: sDesc, lineH: (sAsc - sDesc) * 1.25, vertical, paraRtl, ordered: true, minLen }), [shaped, scale, sAsc, sDesc, vertical, paraRtl, minLen]);

  const active_ = showShaped ? sGeom : geom;
  const width = active_.width;
  const height = active_.height;
  // Right-to-left and vertical text start at the right edge: keep it in view.
  const canvasRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = canvasRef.current;
    if (el) el.scrollLeft = direction === "ltr" ? 0 : el.scrollWidth;
  }, [direction, width]);

  /** The row nearest the point, by its baseline (or column centre in vertical text). */
  function nearestRow(rows: Row[], x: number, y: number): number {
    let best = 0;
    rows.forEach((r, i) => {
      const d = vertical ? Math.abs(r.base - x) : Math.abs((r.carets[0].y1 + r.carets[0].y2) / 2 - y);
      const b = rows[best];
      const db = vertical ? Math.abs(b.base - x) : Math.abs((b.carets[0].y1 + b.carets[0].y2) / 2 - y);
      if (d < db) best = i;
    });
    return best;
  }

  function placeCursor(e: React.MouseEvent<SVGSVGElement>) {
    if (!layout || shapeOn || geom.rows.length === 0) return;
    const r = svgRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const line = nearestRow(geom.rows, x, y);
    const carets = geom.rows[line].carets;
    let best = 0;
    carets.forEach((c, i) => {
      const along = (k: Caret) => (vertical ? Math.abs(k.y1 - y) : Math.abs(k.x1 - x));
      if (along(c) < along(carets[best])) best = i;
    });
    // The gap wins: kerned letters' boxes overlap there.
    const onGap = best > 0 && best < carets.length - 1 && Math.abs(carets[best].x1 - x) <= GRAB_EDGE;
    const inside = newLayout && !vertical && !onGap ? geom.rows[line].cells.findIndex((c) => x > c.box.x + GRAB_EDGE && x < c.box.x + c.box.w - GRAB_EDGE && y >= c.box.y && y <= c.box.y + c.box.h) : -1;
    const letter = layout.lines[line][inside];
    if (letter?.type === "glyph") {
      setCursor({ line, pos: inside });
      return dragShift(e, letter);
    }
    setCursor({ line, pos: best });
    if (best > 0) dragKern(e, line, best - 1);
  }

  function spotAt(e: React.MouseEvent): { line: number; index: number } | null {
    const r = svgRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const rows = showShaped ? sGeom.rows : geom.rows;
    for (let line = 0; line < rows.length; line++) {
      const index = rows[line].cells.findIndex((c) => x >= c.box.x && x < c.box.x + c.box.w && y >= c.box.y && y < c.box.y + c.box.h);
      if (index >= 0) return { line, index };
    }
    return null;
  }

  // ---------- Editing in place (SMO-463) ----------

  /** A double-clicked letter is edited where it is; a shaped one opens in its own tab. */
  const editAt = (e: React.MouseEvent) => {
    const at = spotAt(e);
    if (!at) return;
    if (showShaped) onOpenGlyph(shaped.lines[at.line][at.index].name);
    else if (layout?.lines[at.line][at.index]?.type === "glyph") onEdit(at);
  };

  const placed = useRef(onPlaced);
  useEffect(() => { placed.current = onPlaced; });
  useEffect(() => {
    if (editing && layout) placed.current(placeAround(geom.rows, layout.lines, editing, scale));
  }, [editing, layout, geom, scale]);
  // Back in text mode the cursor is after the glyph that was edited, ready to type.
  const wasEditing = useRef(editing);
  useEffect(() => {
    const was = wasEditing.current;
    wasEditing.current = editing;
    if (!was || editing) return;
    setCursor({ line: was.line, pos: was.index + 1 });
    inputRef.current?.focus();
  }, [editing]);
  /** Edits the glyph before the cursor, or the one after it. */
  /** A tool from the new layout's bar works on the letter at the cursor. */
  const editWith = (tool: Tool) => {
    const index = [cursor.pos, cursor.pos - 1].find((i) => line[i]?.type === "glyph");
    if (index !== undefined) onEdit({ line: cursor.line, index }, tool);
  };
  const fitText = () => {
    const longest = Math.max(0, ...geom.rows.map((row) => Math.abs(row.end - row.start))) / scale;
    const room = (canvasRef.current?.clientWidth ?? 0) - 2 * 64;
    if (longest > 0 && room > 0) setSize(Math.round(Math.min(1000, Math.max(24, (room / longest) * 1000))));
  };
  const editAtCursor = () => {
    const line = layout?.lines[cursor.line] ?? [];
    const index = [cursor.pos - 1, cursor.pos].find((i) => line[i]?.type === "glyph");
    if (index !== undefined) onEdit({ line: cursor.line, index });
  };
  const escape = useRef(editAtCursor);
  useEffect(() => { escape.current = editAtCursor; });
  const busy = useRef(false);
  useEffect(() => { busy.current = picking || featOpen; });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      // Esc in a field of the inspector or a dialog keeps its own meaning.
      const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (e.key !== "Escape" || e.defaultPrevented || busy.current || (field && e.target !== inputRef.current) || document.querySelector("dialog[open], [role=dialog], [role=menu]")) return;
      e.preventDefault();
      escape.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // ---------- Keyboard ----------

  /** Runs a text-tab shortcut (SMO-35): kerning, sidebearings or an exception at the cursor. */
  const textAction = useRef<(id: string, step: number, line: TextItem[], cursor: Cursor, dir: TextDirection) => void>(() => {});
  textAction.current = (id, step, line, cursor, dir) => {
    if (id === "text-measure") { setMeasureLn((m) => ({ ...m, show: !m.show })); return; }
    const before = line[cursor.pos - 1], after = line[cursor.pos];
    const left = before?.type === "glyph" ? before : undefined;
    const right = after?.type === "glyph" ? after : undefined;
    const pairText = (g: Glyph) => (g.kernLeft ? `${g.kernLeft} | ${g.kernRight}` : `${g.name} | ${right?.name ?? "?"}`);
    if (id === "text-kern-decrease" || id === "text-kern-increase" || id === "text-kern-exception") {
      if (kernOff) return showFlash(t("Kerning preview off · kerning shortcuts are off"));
      if (!left || !right) return showFlash(t("Place the cursor between two glyphs to kern them."));
      if (id === "text-kern-exception") {
        if (left.kernKind === "exception" && left.kernLeft && left.kernRight) {
          const [l, r] = [left.kernLeft, left.kernRight];
          run(() => backend.setKerningPair(masterId, l, r, 0, along(left)), "kerned");
          return showFlash(t("Exception removed: {pair}", { pair: `${l} | ${r}` }));
        }
        if (left.kern === 0) return showFlash(t("There is no kerning here to make an exception of."));
        run(async () => (await backend.setGlyphKerning(masterId, left.name, right.name, "exception", left.kern, along(left))).status, "kerned");
        return showFlash(t("Exception {pair}: {value}", { pair: `${left.name} | ${right.name}`, value: left.kern }));
      }
      // In right-to-left text the next glyph is on the left, so the keys turn around.
      const d = step * (id === "text-kern-increase" ? 1 : -1) * (dir === "rtl" ? -1 : 1);
      kern(left, right, (v) => v + d);
      return showFlash(t("Kerning {pair}: {value}", { pair: pairText(left), value: left.kern + d }));
    }
    // Spacing: the glyph after the cursor, else the one before it.
    const g = right ?? left;
    if (spacingLocked) return showFlash(t("Spacing is locked. Choose Show kerning in the Kerning preview menu to space."));
    if (dir === "vertical") return showFlash(t("The spacing shortcuts work in horizontal text."));
    if (!g) return showFlash(t("Place the cursor next to a glyph to space it."));
    if (g.lsb === null || g.rsb === null) return showFlash(t("{glyph} has no outlines to space.", { glyph: g.name }));
    const keys = g.metricsKeys ?? {};
    const linked = id.startsWith("text-lsb") ? keys.left ?? keys.width : id.startsWith("text-rsb") ? keys.right ?? keys.width : keys.left ?? keys.right;
    if (linked) return showFlash(t("{glyph} is linked to “{key}” by a metrics key. Change or remove the key in the glyph's info to space it here.", { glyph: g.name, key: linked }));
    if (id === "text-lsb-increase" || id === "text-lsb-decrease") {
      const v = g.lsb + (id === "text-lsb-increase" ? step : -step);
      run(async () => (await backend.setMetric(g.name, masterId, "lsb", v)).status, "spaced");
      return showFlash(t("{glyph} LSB: {value}", { glyph: g.name, value: v }));
    }
    if (id === "text-rsb-increase" || id === "text-rsb-decrease") {
      const v = g.rsb + (id === "text-rsb-increase" ? step : -step);
      run(async () => (await backend.setMetric(g.name, masterId, "rsb", v)).status, "spaced");
      return showFlash(t("{glyph} RSB: {value}", { glyph: g.name, value: v }));
    }
    if (id === "text-shift-right" || id === "text-shift-left") {
      const dx = id === "text-shift-right" ? step : -step;
      run(async () => (await backend.setMetric(g.name, masterId, "shift", dx)).status, "spaced");
      return showFlash(t("{glyph} LSB: {lsb} · RSB: {rsb}", { glyph: g.name, lsb: g.lsb + dx, rsb: g.rsb - dx }));
    }
  };

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const hit = findTextShortcut(e, latest.current.shortcuts);
      // The writing direction can be set also while typing.
      if (hit && (hit.id === "text-ltr" || hit.id === "text-rtl" || hit.id === "text-vertical")) {
        setDirection(hit.id === "text-ltr" ? "ltr" : hit.id === "text-rtl" ? "rtl" : "vertical");
        e.preventDefault();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (latest.current.shapeOn) return;
      const { layout, cursor, direction: dir } = latest.current;
      if (!layout) return;
      const line = layout.lines[cursor.line] ?? [];
      if (hit) {
        e.preventDefault();
        textAction.current(hit.id, hit.step, line, cursor, dir);
        return;
      }
      if (e.ctrlKey || e.altKey) return;
      const move = (c: Cursor) => { setCursor(c); e.preventDefault(); };
      const forward = () => move(cursor.pos < line.length ? { ...cursor, pos: cursor.pos + 1 } : cursor);
      const back = () => move(cursor.pos > 0 ? { ...cursor, pos: cursor.pos - 1 } : cursor);
      const toLine = (d: number) => {
        const l = cursor.line + d;
        if (l >= 0 && l < layout.lines.length) move({ line: l, pos: Math.min(cursor.pos, layout.lines[l].length) });
      };
      if (dir === "vertical") {
        if (e.key === "ArrowDown") forward();
        else if (e.key === "ArrowUp") back();
        else if (e.key === "ArrowLeft") toLine(1);
        else if (e.key === "ArrowRight") toLine(-1);
      } else if (e.key === "ArrowLeft") { if (dir === "rtl") forward(); else back(); }
      else if (e.key === "ArrowRight") { if (dir === "rtl") back(); else forward(); }
      else if (e.key === "ArrowUp") toLine(-1);
      else if (e.key === "ArrowDown") toLine(1);
      if (e.key === "Home") move({ ...cursor, pos: 0 });
      else if (e.key === "End") move({ ...cursor, pos: line.length });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  // ---------- Render ----------

  const current: Glyph | undefined = after?.type === "glyph" ? after : before?.type === "glyph" ? before : undefined;
  // The current glyph's kerning with the glyph on each side of it.
  const at = current ? (layout?.lines[cursor.line] ?? []).indexOf(current) : -1;
  const beside = (i: number) => { const it = layout?.lines[cursor.line]?.[i]; return it?.type === "glyph" ? it : undefined; };
  const prev = beside(at - 1), next = beside(at + 1);
  // The sides are those on screen: in right-to-left text the previous glyph is on the right.
  const onLeft = (name: string) => t("Kerning with {glyph} on the left", { glyph: name });
  const onRight = (name: string) => t("Kerning with {glyph} on the right", { glyph: name });
  const neighbours = current && at >= 0 ? [
    ...(prev ? [{ label: (current.rtl ? onRight : onLeft)(prev.name), left: prev, right: current }] : []),
    ...(next ? [{ label: (current.rtl ? onLeft : onRight)(next.name), left: current, right: next }] : []),
  ] : [];
  const groupsOfPair = pair ? pairGroups(along(pair.left), pair.left, pair.right) : null;
  const hasGroups = !!groupsOfPair?.some(Boolean);
  // The engine also calls a pair an exception when only one glyph has a group; here it
  // means the value in use is more specific than what "All similar letters" would write.
  const groupKey = (name: string, group: string | null) => (group ? `@${group}` : name);
  const excepted = !!pair?.left.kernLeft && !!groupsOfPair && (pair.left.kernLeft !== groupKey(pair.left.name, groupsOfPair[0]) || pair.left.kernRight !== groupKey(pair.right.name, groupsOfPair[1]));
  const applyTo: { id: KernMode; label: string; note: string }[] = pair ? [
    { id: "group", label: t("All similar letters"), note: t("Every glyph in the same groups") },
    { id: "exception", label: t("Only this pair"), note: t("Makes an exception") },
    { id: "leftException", label: t("This {glyph} with all similar letters", { glyph: pair.left.name }), note: pair.left.rtl ? t("Makes an exception for the right glyph") : t("Makes an exception for the left glyph") },
    { id: "rightException", label: t("All similar letters with this {glyph}", { glyph: pair.right.name }), note: pair.left.rtl ? t("Makes an exception for the left glyph") : t("Makes an exception for the right glyph") },
  ] : [];
  const neighbourFields = !vertical && neighbours.map(({ label, left, right }) => (
    <NumField key={label} label={label} value={kernOff ? null : left.kern} disabled={previewing || kernOff} onCommit={(v) => kern(left, right, () => v)} />
  ));
  // What "Similar letters" moves besides this pair, in words.
  const [leftOf, rightOf] = groupsOfPair ?? [null, null];
  const similarNote = !pair ? "" : leftOf && rightOf ? t("Also moves every letter in the {left} group with every letter in the {right} group.", { left: leftOf, right: rightOf })
    : rightOf ? t("Also moves {glyph} with every letter in the {group} group.", { glyph: pair.left.name, group: rightOf })
    : t("Also moves every letter in the {group} group with {glyph}.", { group: leftOf ?? "", glyph: pair.right.name });
  const unkerned = useUnkerned(masterId, version, newLayout && active);
  // The pair last added after the words, so the next one takes its place.
  const added = useRef("");
  const pickPair = (p: CheckPair) => {
    const wanted = glyphText(p.left.name) + glyphText(p.right.name);
    const base = added.current && text.endsWith(added.current) ? text.slice(0, -added.current.length) : text;
    added.current = ` ${wanted}`;
    const next = base + added.current;
    setText(next);
    backend.textLayout(next, masterId, location, direction).then((r) => {
      const last = r.lines.length - 1;
      setCursor({ line: last, pos: r.lines[last].length - 1 });
    }, onError);
    inputRef.current?.focus();
  };
  // Show Group Members: the other glyphs of the pair's kerning groups, behind it.
  const mateNames = showMates && pair && direction === "ltr"
    ? [...groupMates(glyphs, pair.left.name, "left"), ...groupMates(glyphs, pair.right.name, "right")].join(" ")
    : "";
  useEffect(() => {
    if (!mateNames) return;
    let live = true;
    backend.textLayout(mateNames.split(" ").map(glyphText).join(""), masterId, location, direction).then((r) => {
      if (live) setMates(Object.fromEntries(r.lines.flat().flatMap((it) => (it.type === "glyph" ? [[it.name, { svg: it.svg, width: it.width }]] : []))));
    }, onError);
    return () => { live = false; };
  }, [mateNames, masterId, location, direction, version, onError]);

  // The cursor's line at reading size, on a solid ground.
  const sample = useMemo(() => {
    const items = layout?.lines[cursor.line] ?? [];
    let x = 0;
    const paths: { d: string; x: number }[] = [];
    for (const i of visualOrder(items.map((it) => it.rtl), paraRtl)) {
      const it = items[i];
      const kernBy = it.type === "glyph" && !kernOff ? it.kern : 0;
      if (it.rtl) x += kernBy;
      if (it.type === "glyph" && it.svg) paths.push({ d: it.svg, x });
      x += it.type === "glyph" ? it.width : MISSING_WIDTH;
      if (!it.rtl) x += kernBy;
    }
    return { paths, width: Math.max(x, 1) };
  }, [layout, cursor.line, paraRtl, kernOff]);
  const changedOptions = shapeOn || previewing || kernPreview !== "on" || (newLayout && direction !== "ltr");
  const canvasChecks = (
    <>
        <label className="check-row k-caption"><input type="checkbox" checked={showMetrics} onChange={(e) => setShowMetrics(e.target.checked)} /> {t("Metrics")}</label>
        <label className="check-row k-caption"><input type="checkbox" checked={showMates} onChange={(e) => setShowMates(e.target.checked)} /> {t("Show Group Members")}</label>
        <label className="check-row k-caption" title={t("Measurement line: the distances from each glyph's edges to its outline, and between crossings, at one height ({keys})", { keys: keysOf("text-measure") })}>
          <input type="checkbox" checked={measureLn.show} onChange={(e) => setMeasureLn((m) => ({ ...m, show: e.target.checked }))} /> {t("Measure")}
        </label>
        {measureLn.show && (
          <input type="number" className="text-input measure-height" value={measureY} step={10} aria-label={t("Measurement line height")}
            onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setMeasureLn((m) => ({ ...m, height: Math.round(v) })); }} />
        )}
    </>
  );
  const stepButtons = ([[-1, "‹", t("Previous sample string")], [1, "›", t("Next sample string")]] as const).map(([step, mark, label]) => (
    <button key={step} type="button" className="icon-btn" aria-label={label} title={label} disabled={!samples.length}
      onClick={() => setText((old) => stepSample(samples, old, step))}>{mark}</button>
  ));
  const directions = (
    <fieldset className="segmented dir-seg" aria-label={t("Writing direction")}>
      {DIRECTIONS.map((d) => (
        <button key={d.id} type="button" aria-pressed={direction === d.id} aria-label={t(d.label)} title={`${t(d.title)} (${keysOf(d.shortcut)})`} className={`segment${direction === d.id ? " is-selected" : ""}`} onClick={() => setDirection(d.id)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d.icon} /></svg>
        </button>
      ))}
    </fieldset>
  );
  const sizeSlider = (
    <>
      <input type="range" min={24} max={320} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label={t("Text size")} className="size-slider" />
      <span className="k-caption muted zoom">{size} px</span>
    </>
  );

  return (
    <div className="textview" ref={zoomRef}>
      {!newLayout && <LeftRail parts={["glyphs"]} />}
      {active && (!newLayout || listOpen) && <TextGlyphList masterId={masterId} version={version} current={current?.name}
        onPick={(g) => { setText((old) => `${old}${g.character?.trim() && g.character !== "/" ? g.character : `/${g.name} `}`); setCursor({ line: Number.MAX_SAFE_INTEGER, pos: Number.MAX_SAFE_INTEGER }); }} />}
      <div className="text-main">
      {picking && active && <SamplePicker groups={sampleGroups} current={text} onPick={setText} onClose={() => setPicking(false)} />}
      <div className={`toolbar${newLayout ? " space-bar" : ""}`} role="toolbar" aria-label={t("Text tools")}>
        {newLayout && modes}
        <input ref={inputRef} className="text-input" value={text} dir="auto" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (newLayout && e.key === "Enter" && !e.nativeEvent.isComposing && !shapeOn && direction === "ltr" && unkerned.length) pickPair(unkerned[(unkerned.findIndex((p) => p.key === pairKey) + 1) % unkerned.length]); }} aria-label={t("Sample text")} placeholder={t("Type text, or /glyphname")} spellCheck={false} />
        {newLayout && (
          <fieldset className="space-strings" aria-label={t("Spacing strings")}>
            {[null, ...SPACING_STRINGS].map((p) => {
              const on = p === null ? !SPACING_STRINGS.includes(text) : p === text;
              return <button key={p ?? "words"} type="button" className={`chip-btn${on ? " is-selected" : ""}`} aria-pressed={on} onClick={() => spaceWith(p)}>{p ?? t("Words")}</button>;
            })}
          </fieldset>
        )}
        <select className="select" aria-label={t("Sample strings")} value="" onChange={(e) => e.target.value && setText(e.target.value)}>
          <option value="">{newLayout ? t("Samples") : t("Samples…")}</option>
          {sampleGroups.map((g, i) => <optgroup key={i} label={g.name}>{g.strings.map((p, j) => <option key={j} value={p}>{p}</option>)}</optgroup>)}
        </select>
        {!newLayout && <>
          {stepButtons}
          <span className="toolbar-sep" />
          {directions}
        </>}
        {newLayout && <>
          <span className="spacer" />
          <span className="k-caption muted space-hint">{t("Drag a letter or a gap")}</span>
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={listOpen} title={t("Ctrl+F · Enter takes the first match")} onClick={() => showList(!listOpen)}>{t("Glyphs")}</button>
        </>}
        <div className="feat-picker" ref={featRef}>
          <button type="button" className={`btn btn-secondary btn-sm${changedOptions ? " is-on" : ""}`} aria-expanded={featOpen} aria-haspopup="true" onClick={() => setFeatOpen(!featOpen)}>{t("Options")}</button>
          {featOpen && (
            <fieldset className="feat-pop text-options" aria-label={t("Text options")}>
              {newLayout && <>
                <span className="k-overline muted">{t("Writing direction")}</span>
                {directions}
                <span className="k-overline muted">{t("Sample strings")}</span>
                <div className="row">{stepButtons}</div>
              </>}
              <span className="k-overline muted">{t("Kerning preview")}</span>
        <select className="select" aria-label={t("Kerning preview")} value={kernPreview} onChange={(e) => setKernPreview(e.target.value as KerningPreview)}
          title={t("No kerning sets the text without kerning and turns the kerning shortcuts off. Locked keeps the spacing fixed so only kerning changes.")}>
          {PREVIEWS.map((p) => <option key={p.id} value={p.id}>{t(p.label)}</option>)}
        </select>
              <span className="k-overline muted">{t("Show at")}</span>
        <div className="location-picker">
          <select className="select" aria-label={t("Preview location")} value={preview} onChange={(e) => {
            const v = e.target.value;
            if (v === "custom" && info) setCustom(Object.fromEntries(info.axes.map((a) => [a.tag, custom[a.tag] ?? a.default])));
            setPreview(v);
          }}>
            <option value="">{t("Current master")}</option>
            {info?.instances.map((i) => <option key={i.name} value={`i:${i.name}`}>{t("Instance: {name}", { name: i.name })}</option>)}
            {info && info.axes.length > 0 && info.masters.length > 1 && <option value="custom">{t("Custom location…")}</option>}
          </select>
          {preview === "custom" && info?.axes.map((a) => (
            <label key={a.tag} className="axis-slider k-caption" title={a.name}>
              {a.tag}
              <input type="range" min={a.min} max={a.max} step={1} value={custom[a.tag] ?? a.default} onChange={(e) => setCustom({ ...custom, [a.tag]: Number(e.target.value) })} />
              <span className="k-code">{Math.round(custom[a.tag] ?? a.default)}</span>
            </label>
          ))}
        </div>
              {!newLayout && <>
              <span className="k-overline muted">{t("On the canvas")}</span>
              {canvasChecks}
              </>}
              <span className="k-overline muted">{t("Feature preview")}</span>
              {!featView ? (
                <p className="k-caption muted">{t("Feature preview needs the desktop app.")}</p>
              ) : (
                <>
                  <label className="check-row" title={t("Shape the sample text with the font's OpenType features")}>
                    <input type="checkbox" checked={shapeOn} onChange={(e) => setShapeOn(e.target.checked)} />
                    <span className="k-body">{t("Shape preview")}</span>
                  </label>
                  {languagesIn(featView).length > 0 && (
                    <label className="info-field">
                      <span className="k-caption muted">{t("Language")}</span>
                      <select className="select" aria-label={t("Language")} value={language} onChange={(e) => { setLanguage(e.target.value); setShapeOn(true); }}>
                        <option value="">{t("Default")}</option>
                        {languagesIn(featView).map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                      </select>
                    </label>
                  )}
                  {featTags.length === 0 ? (
                    <p className="k-caption muted">{t("No features in this font yet. Add them in Font settings.")}</p>
                  ) : featTags.map((tag) => (
                    <label key={tag} className="check-row">
                      <input type="checkbox" checked={featChecked(tag)} onChange={(e) => setOverrides({ ...overrides, [tag]: e.target.checked })} />
                      <span className="k-body fea-tag">{tag}</span>
                    </label>
                  ))}
                </>
              )}
            </fieldset>
          )}
        </div>
        {!newLayout && <>
          <span className="spacer" />
          {sizeSlider}
        </>}
      </div>
      <div className="text-stage">
      {newLayout && (
        <EditToolbar tool="select" selectShape="rect" preset={preset} onSelectShape={() => {}} onText={() => inputRef.current?.focus()}
          onTool={(tool) => { if (tool !== "select") editWith(tool); }}
          extra={<ViewControls toggles={[]} showSidebar={false} showPreview={false} zoom={size / 1000} onZoom={resize} onFit={fitText}>{canvasChecks}</ViewControls>} />
      )}
      {!text.trim() && (
        <div className="empty text-empty">
          <span className="text-empty-cursor" aria-hidden="true" />
          <p className="k-subtitle">{t("Type to add glyphs")}</p>
          <p className="k-body muted">{t("Use /glyphname for glyphs without a character. Or start with a sample string:")}</p>
          <div className="text-empty-samples">
            {samples.slice(0, 6).map((p, i) => <button key={`${i}:${p}`} type="button" className="chip-btn" onClick={() => setText(p)}>{p}</button>)}
          </div>
        </div>
      )}
      {text.trim() && <p className="k-caption muted text-tip">{t("Type to change the text. Double-click a letter to edit its outline.")}</p>}
      <div className="text-canvas" ref={canvasRef} hidden={!text.trim()}>
        <svg ref={svgRef} width={width} height={height} style={{ minWidth: "100%" }} data-direction={direction} onMouseDown={placeCursor} onDoubleClick={editAt}>
          {!showShaped && layout?.lines.map((ln, li) => {
            const row = geom.rows[li];
            if (!row) return null;
            const by = row.base;
            const pairKern = cursor.line === li && !vertical ? (ln[cursor.pos - 1]?.type === "glyph" ? (ln[cursor.pos - 1] as Glyph) : undefined) : undefined;
            const caret = cursor.line === li ? row.carets[cursor.pos] : undefined;
            return (
              <g key={li}>
                {showMetrics && metrics && !vertical && ([[t("Ascender"), metrics.ascender], [t("x-height"), metrics.xHeight], [t("Baseline"), 0], [t("Descender"), metrics.descender]] as const).map(([label, m]) => (
                  <g key={label}>
                    <line x1={0} x2={Math.max(width, 6000)} y1={by - m * scale} y2={by - m * scale} className={m === 0 ? "metric-line baseline" : "metric-line"} />
                    <text x={paraRtl ? row.start - 24 : row.end + 24} y={by - m * scale - 4} className="metric-label" textAnchor={paraRtl ? "end" : undefined}>{label}</text>
                  </g>
                ))}
                {showMetrics && vertical && <line x1={by} x2={by} y1={0} y2={height} className="metric-line baseline" />}
                {showMates && cursor.line === li && pair && direction === "ltr" && ([["left", cursor.pos - 1], ["right", cursor.pos]] as const).map(([side, i]) => (
                  groupMates(glyphs, side === "left" ? pair.left.name : pair.right.name, side).map((name) => {
                    const mate = mates[name], cell = row.cells[i], own = ln[i];
                    if (!mate || !cell || own?.type !== "glyph") return null;
                    // The left side of a pair lines up on its right edge.
                    const x = side === "left" ? cell.ox + (own.width - mate.width) * scale : cell.ox;
                    return <path key={`${side}:${name}`} d={mate.svg} transform={`translate(${x} ${cell.oy}) scale(${scale} ${-scale})`} className="group-mate" />;
                  })
                ))}
                {ln.map((it, i) => {
                  const cell = row.cells[i];
                  const b = cell.box;
                  // A dragged left sidebearing moves the outline inside its box.
                  const ox = (drag?.kind === "lsb" || drag?.kind === "shift") && it.type === "glyph" && it.name === drag.name ? cell.ox + drag.delta * scale : cell.ox;
                  return it.type === "glyph" ? (
                    <g key={i}>
                      {newLayout && current === it && <rect x={b.x} y={b.y} width={b.w} height={b.h} className="space-current" />}
                      {showMetrics && <rect x={b.x} y={b.y} width={b.w} height={b.h} className="sb-box" />}
                      {newLayout && !vertical && it.lsb !== null && <rect x={b.x + GRAB_EDGE} y={b.y} width={Math.max(0, b.w - 2 * GRAB_EDGE)} height={b.h} className="letter-grab" />}
                      {showMetrics && !vertical && (
                        <LineMetrics below={newLayout} box={ownSpan(b, row.cells)} lsb={it.lsb} width={it.width} rsb={it.rsb} />
                      )}
                      {it.svg ? (<>
                        {it.color?.length ? (
                          <g transform={`translate(${ox} ${cell.oy}) scale(${scale} ${scale})`}><title>{it.name}</title><ColorGlyph layers={it.color} palette={layout?.palette ?? []} /></g>
                        ) : (
                          <path d={it.svg} transform={`translate(${ox} ${cell.oy}) scale(${scale} ${-scale})`} className={it.incompatible ? "text-glyph is-incompatible" : "text-glyph"}><title>{it.incompatible ? t("{name}: masters can't be interpolated (default master shown)", { name: it.name }) : it.name}</title></path>
                        )}
                      </>) : it.unicode === "0020" || it.name === "space" ? null : (
                        <g>
                          <title>{t("{glyph} is not drawn yet", { glyph: it.name })}</title>
                          <rect x={b.x + 3} y={cell.oy - 700 * scale} width={Math.max(0, b.w - 6)} height={700 * scale} rx={4} className="undrawn-box" />
                          <text x={b.x + b.w / 2} y={cell.oy - 150 * scale} className="text-placeholder" fontSize={size * 0.6}>{it.unicode ? String.fromCodePoint(parseInt(it.unicode, 16)) : "?"}</text>
                        </g>
                      )}
                      {!vertical && !previewing && !spacingLocked && current === it && it.lsb !== null && (["lsb", "rsb"] as const).map((side) => (
                        <rect key={side} x={side === "lsb" ? b.x : b.x + b.w - 8} y={b.y} width={8} height={22} rx={3} className="sb-handle" onMouseDown={(e) => dragSide(e, it, side)} onDoubleClick={(e) => e.stopPropagation()}>
                          <title>{side === "lsb" ? t("Drag to change the left sidebearing") : t("Drag to change the right sidebearing")}</title>
                        </rect>
                      ))}
                      {!vertical && it.kern !== 0 && (() => {
                        // A bar over the gap or overlap the kerning makes; exceptions get a marker too.
                        const bar = kernBar(b.x, it.width, it.kern, it.rtl, scale);
                        const exception = it.kernKind === "exception";
                        const value = it.kern > 0 ? `+${it.kern}` : String(it.kern);
                        const pair = it.kernLeft && it.kernRight ? `${it.kernLeft} | ${it.kernRight}` : `${it.name} | ?`;
                        const tip = exception
                          ? t("Exception kerning {value} ({pair}) · click to open it in the Kerning window", { value, pair })
                          : t("Group kerning {value} ({pair}) · click to open it in the Kerning window", { value, pair });
                        const cx = bar.x + bar.w / 2;
                        return (
                          <g className={`kern-bar-group${exception ? " is-exception" : ""}`} role="button" aria-label={tip}
                            onMouseDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
                            onClick={() => it.kernLeft && it.kernRight && onOpenKerning?.(it.kernLeft, it.kernRight, along(it))}>
                            <title>{tip}</title>
                            <rect x={cx - Math.max(bar.w, 16) / 2} y={by + 2} width={Math.max(bar.w, 16)} height={exception ? 36 : 28} className="kern-hit" />
                            <rect x={bar.x} y={by + 4} width={Math.max(bar.w, 2)} height={6} className={`kern-bar ${it.kern < 0 ? "neg" : "pos"}`} />
                            {exception && <path d={`M${cx} ${by + 12}l4 4-4 4-4-4z`} className="kern-exception-mark" />}
                            <text x={cx} y={by + (exception ? 32 : 24)} className={`kern-mark ${it.kern < 0 ? "neg" : "pos"}`}>{value}</text>
                          </g>
                        );
                      })()}
                    </g>
                  ) : (
                    <g key={i}>
                      {vertical
                        ? <rect x={b.x + 4} y={b.y + 4} width={Math.max(0, b.w - 8)} height={Math.max(0, b.h - 8)} className="missing-box" />
                        : <rect x={b.x + 4} y={by - 600 * scale} width={MISSING_WIDTH * scale - 8} height={600 * scale} className="missing-box" />}
                      <text x={b.x + b.w / 2} y={vertical ? b.y + b.h / 2 : by - 260 * scale} className="missing-text">{it.text}</text>
                    </g>
                  );
                })}
                {measuring && (() => {
                  // The measurement line: from each glyph's edges to its outline, and between crossings.
                  const ly = by - measureY * scale;
                  return (
                    <g className="text-measure">
                      <line x1={0} x2={Math.max(width, 6000)} y1={ly} y2={ly} className="text-measure-line" pointerEvents="none" />
                      {ln.map((it, i) => it.type !== "glyph" ? null : measureSpans(crossings[it.name] ?? [], it.width).map((s, k) => {
                        const ox = row.cells[i].ox;
                        const x0 = ox + s.x0 * scale, x1 = ox + s.x1 * scale;
                        return (
                          <g key={`${i}:${k}`} pointerEvents="none">
                            <line x1={x0} x2={x0} y1={ly - 4} y2={ly + 4} className="text-measure-tick" />
                            {/* Sidebearings below the line, stems and counters above, so neighbours don't collide. */}
                            <text x={(x0 + x1) / 2} y={s.kind === "side" ? ly + 14 : ly - 5} className={`text-measure-label is-${s.kind}`}>{formatDistance(s.x1 - s.x0)}</text>
                          </g>
                        );
                      }))}
                      <g className="text-measure-grip" transform={`translate(${paraRtl ? Math.max(width, 0) - 14 : 14} ${ly})`}
                        onMouseDown={(e) => startMeasureDrag(e, by)} role="slider" aria-label={t("Measurement line height")} aria-valuenow={measureY}>
                        <title>{t("Drag to move the measurement line (height {y})", { y: measureY })}</title>
                        <circle r={7} />
                        <path d="M-3 -1.5h6M-3 1.5h6" />
                      </g>
                    </g>
                  );
                })()}
                {caret && (
                  <>
                    <line x1={caret.x1} x2={caret.x2} y1={caret.y1} y2={caret.y2} className="text-cursor" />
                    {pairKern && !kernOff && ln[cursor.pos]?.type === "glyph" && (
                      <g transform={`translate(${caret.x1} ${newLayout ? by - asc * scale - 16 : by - desc * scale + 22})`} className="kern-drag" onMouseDown={(e) => dragKern(e, li, cursor.pos - 1)}>
                        <title>{t("Drag to kern · {keys} for 1 unit", { keys: `${keysOf("text-kern-decrease")} / ${keysOf("text-kern-increase")}` })}</title>
                        {(() => {
                          const value = pairKern.kern === 0 ? "0" : pairKern.kern > 0 ? `+${pairKern.kern}` : String(pairKern.kern);
                          const label = `◂ ${value.replace("-", "−")} ▸`;
                          const w = Math.max(56, label.length * 7.4 + 16);
                          return <>
                            <rect x={-w / 2} y={-14} width={w} height={22} rx={6} className={`kern-badge${pairKern.kernKind === "exception" ? " is-exception" : ""}`} />
                            <text x={0} y={2} className="kern-badge-text">{label}</text>
                          </>;
                        })()}
                      </g>
                    )}
                  </>
                )}
              </g>
            );
          })}
          {showShaped && shaped.lines.map((ln, li) => {
            const row = sGeom.rows[li];
            if (!row) return null;
            const by = row.base;
            return (
              <g key={li}>
                {showMetrics && sMetrics && !vertical && [sMetrics.ascender, sMetrics.xHeight, 0, sMetrics.descender].map((m) => (
                  <line key={m} x1={0} x2={Math.max(width, 6000)} y1={by - m * scale} y2={by - m * scale} className={m === 0 ? "metric-line baseline" : "metric-line"} />
                ))}
                {showMetrics && vertical && <line x1={by} x2={by} y1={0} y2={height} className="metric-line baseline" />}
                {ln.map((g, i) => (
                  <g key={i} transform={`translate(${row.cells[i].ox} ${row.cells[i].oy})`}>
                    <title>{g.name}</title>
                    {g.color?.length ? (
                      <g transform={`scale(${scale} ${scale})`}><ColorGlyph layers={g.color} palette={shaped.palette ?? []} /></g>
                    ) : g.svg ? (
                      <path d={g.svg} transform={`scale(${scale} ${-scale})`} className="text-glyph" />
                    ) : null}
                  </g>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      </div>
      <section className={`text-preview-panel${panelOpen ? "" : " is-closed"}`} aria-label={t("Preview")}>
        <div className="row text-preview-head">
          <button type="button" className="transform-head" aria-expanded={panelOpen} onClick={() => setPanelOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Preview")}
          </button>
          <span className="spacer" />
          {panelOpen && (
            <label className="k-caption text-preview-size">
              {t("Size")}
              <select className="select" value={panelSize} onChange={(e) => setPanelSize(Number(e.target.value))} aria-label={t("Preview size")}>
                {[24, 36, 48, 64].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
        </div>
        {panelOpen && (
          <div className="text-preview-rows">
            {panelLayouts.map((row) => {
              const sc = panelSize / 1000;
              const reach = cursiveReach(row.layout.lines.map((ln) => attachCursive(ln.map((it) => (it.type === "glyph" ? it : null)))));
              const rasc = row.layout.metrics.ascender + reach.rise;
              let x = 0;
              // Lines follow each other in reading order; right-to-left text from the right.
              const lines = paraRtl ? [...row.layout.lines].reverse() : row.layout.lines;
              const items = lines.flatMap((ln, li) => {
                const joined = attachCursive(ln.map((it) => (it.type === "glyph" ? it : null)));
                const out = visualOrder(ln.map((it) => it.rtl), paraRtl).map((i) => {
                  const it = ln[i];
                  const kernPx = it.type === "glyph" && !kernOff ? it.kern * sc : 0;
                  if (it.rtl) x += kernPx;
                  const at = x;
                  x += (it.type === "glyph" ? joined[i].adv : MISSING_WIDTH) * sc;
                  if (!it.rtl) x += kernPx;
                  return it.type === "glyph" && it.svg ? <path key={`${li}:${i}`} d={it.svg} transform={`translate(${at + joined[i].dx * sc} ${(rasc - joined[i].dy) * sc}) scale(${sc} ${-sc})`} /> : null;
                });
                x += 300 * sc;
                return out;
              });
              return (
                <div key={row.id} className={`text-preview-row${row.id === masterId ? " is-current" : ""}`}>
                  <span className="k-caption text-preview-name">{row.name}</span>
                  <svg width={Math.max(1, x)} height={(rasc - row.layout.metrics.descender + reach.drop) * sc} aria-label={row.name}>{items}</svg>
                </div>
              );
            })}
          </div>
        )}
      </section>
      <footer className="statusbar k-caption text-status" title={t("Click to place the cursor · arrow keys move · {kern} kerns · {rsb} and {lsb} space (Shift for 10) · double-click a glyph to edit it · Settings › Shortcuts lists all keys", {
        kern: `${keysOf("text-kern-decrease")} / ${keysOf("text-kern-increase")}`, rsb: `${keysOf("text-rsb-decrease")} / ${keysOf("text-rsb-increase")}`, lsb: `${keysOf("text-lsb-increase")} / ${keysOf("text-lsb-decrease")}` })}>
        <span role="status">{flash ? flash : shapeOn ? t("Feature preview · spacing edits are paused: turn off Shape preview to edit") : previewing ? t("Previewing an interpolated location · spacing edits are paused: choose “Current master” to edit")
          : before?.type === "glyph" && after?.type === "glyph" ? t("Text mode · cursor between {left} | {right}", { left: before.name, right: after.name }) : t("Text mode")}</span>
        <span className="spacer" />
        {!shapeOn && !previewing && !vertical && kernOff && <span>{t("Kerning preview off · kerning shortcuts are off")}</span>}
        {!shapeOn && !previewing && !vertical && !kernOff && before?.type === "glyph" && after?.type === "glyph" && (
          <span>{spacingLocked ? `${t("Spacing locked")} · ` : ""}{before.kernLeft ? t("Kerning {value} ({pair}) · Alt+←/→", { value: before.kern, pair: `${before.kernLeft} | ${before.kernRight}` }) : t("No kerning · Alt+←/→ to kern")}</span>
        )}
      </footer>
      </div>
      <aside className={`text-inspector${newLayout ? " words-panel" : ""}`} aria-label={t("Spacing")}>
        {shapeOn ? (
          <p className="k-body muted">{t("Feature preview · spacing edits are paused: turn off Shape preview to edit")}</p>
        ) : !current ? (
          <p className="k-body muted">{t("Click between two letters to kern them, or next to one to space it.")}</p>
        ) : (
          <>
            <header className={newLayout && pair ? "words-head" : "text-inspector-head"}>
              <span className="k-title">{!pair ? current.name : newLayout ? t("{left} and {right}", { left: pair.left.name, right: pair.right.name }) : `${pair.left.name}  ${pair.right.name}`}</span>
              {newLayout && pair
                ? <NumField label={t("Kern")} value={kernOff ? null : pair.left.kern} disabled={previewing || kernOff} onCommit={(v) => kern(pair.left, pair.right, () => v)} />
                : <span className="k-caption muted">{pair ? t("Space between these two letters") : current.unicode ? `U+${current.unicode}` : ""}</span>}
            </header>
            {newLayout && pair && hasGroups && (
              <section className="kern-apply-row">
                {excepted ? <p className="k-caption muted">{t("This pair already has an exception: changing the value edits it.")}</p> : (
                  <>
                    <div className="kern-apply-head">
                      <span className="k-caption muted">{t("Apply to")}</span>
                      <Segmented<KernMode> label={t("Apply to")} value={mode} disabled={previewing || kernOff} onChange={(to) => setChoice({ pair: pairKey, mode: to })}
                        options={[{ value: "group", label: t("Similar letters") }, { value: "exception", label: t("Only this pair") }]} />
                    </div>
                    <p className="k-caption muted">{mode !== "group" ? applyTo.find((m) => m.id === mode)?.note : similarNote}</p>
                    <details className="kern-apply" open={mode === "leftException" || mode === "rightException" ? true : undefined}>
                      <summary className="k-caption">{t("More exceptions")}</summary>
                      {applyTo.slice(2).map((m) => <ApplyChoice key={m.id} name={applyName} choice={m} checked={mode === m.id} onPick={() => setChoice({ pair: pairKey, mode: m.id })} />)}
                    </details>
                  </>
                )}
              </section>
            )}
            {!newLayout && pair && (
              <section className="text-inspector-section">
                <h3 className="k-body-strong">{t("Kerning")}</h3>
                <NumField label={t("Value")} value={kernOff ? null : pair.left.kern} disabled={previewing || kernOff} onCommit={(v) => kern(pair.left, pair.right, () => v)} />
                {hasGroups && excepted && <p className="k-caption muted">{t("This pair already has an exception: changing the value edits it.")}</p>}
                {hasGroups && !excepted && (
                  <fieldset className="kern-apply" disabled={previewing || kernOff}>
                    <legend className="k-caption muted">{t("Apply to")}</legend>
                    {applyTo.slice(0, 2).map((m) => <ApplyChoice key={m.id} name={applyName} choice={m} checked={mode === m.id} onPick={() => setChoice({ pair: pairKey, mode: m.id })} />)}
                    <details open={mode === "leftException" || mode === "rightException" ? true : undefined}>
                      <summary className="k-caption">{t("More exceptions")}</summary>
                      {applyTo.slice(2).map((m) => <ApplyChoice key={m.id} name={applyName} choice={m} checked={mode === m.id} onPick={() => setChoice({ pair: pairKey, mode: m.id })} />)}
                    </details>
                  </fieldset>
                )}
              </section>
            )}
            <section className="text-inspector-section">
              <h3 className="k-body-strong">{t("Spacing of {glyph}", { glyph: current.name })}</h3>
              {!newLayout && neighbourFields}
              <div className="text-inspector-row">
          {vertical ? (<>
            <NumField label={t("TSB")} value={current.tsb} disabled={current.tsb === null || previewing || spacingLocked} onCommit={(v) => setVertical(current.name, "tsb", v)} />
            <NumField label={t("Height")} value={current.vAdvance} disabled={previewing || spacingLocked} onCommit={(v) => setVertical(current.name, "advance", v)} />
            <NumField label={t("BSB")} value={current.bsb} disabled={current.bsb === null || previewing || spacingLocked} onCommit={(v) => setVertical(current.name, "bsb", v)} />
            <NumField label={t("Origin")} value={current.vOrigin} disabled={previewing || spacingLocked} onCommit={(v) => setVertical(current.name, "origin", v)} />
          </>) : (<>
            <NumField short={newLayout ? t("L|side") : undefined} label={t("Left")} value={current.lsb} disabled={current.lsb === null || previewing || spacingLocked} onCommit={(v) => setMetric(current.name, "lsb", v)} />
            <NumField short={newLayout ? t("W|width") : undefined} label={t("Width")} value={current.width} disabled={previewing || spacingLocked} onCommit={(v) => setMetric(current.name, "width", v)} />
            <NumField short={newLayout ? t("R|side") : undefined} label={t("Right")} value={current.rsb} disabled={current.rsb === null || previewing || spacingLocked} onCommit={(v) => setMetric(current.name, "rsb", v)} />
          </>)}
              </div>
              <div className="text-inspector-row">
                {vertical ? (<>
                  <GroupField label={t("Top group")} value={current.topGroup} disabled={previewing} onCommit={(v) => setVerticalGroups(current.name, v, current.bottomGroup)} />
                  <GroupField label={t("Bottom group")} value={current.bottomGroup} disabled={previewing} onCommit={(v) => setVerticalGroups(current.name, current.topGroup, v)} />
                </>) : (<>
                  <GroupField label={t("Left group")} value={current.leftGroup} disabled={previewing} onCommit={(v) => setGroups(current.name, v, current.rightGroup)} />
                  <GroupField label={t("Right group")} value={current.rightGroup} disabled={previewing} onCommit={(v) => setGroups(current.name, current.leftGroup, v)} />
                </>)}
              </div>
              {newLayout && !vertical && neighbours.length > 0 && (
                <details className="words-sides">
                  <summary className="k-caption">{t("Kerning on both sides")}</summary>
                  {neighbourFields}
                </details>
              )}
            </section>
            {!newLayout && !vertical && sample.paths.length > 0 && (
              <section className="text-inspector-section">
                <h3 className="k-body-strong">{t("Preview")}</h3>
                <svg className="text-inspector-preview" viewBox={`0 ${-asc} ${sample.width} ${asc - desc}`}>
                  <title>{text}</title>
                  {sample.paths.map((g, i) => <path key={i} d={g.d} transform={`translate(${g.x} 0) scale(1 -1)`} />)}
                </svg>
              </section>
            )}
          </>
        )}
        {newLayout && (
          <>
            {!shapeOn && direction === "ltr" && <PairsToCheck pairs={unkerned} current={pairKey} metrics={{ ascender: asc, descender: desc }} masterId={masterId} onPick={pickPair} onUse={(pairs) => run(() => backend.applyKerningSuggestions(masterId, pairs), "kerned")} />}
            {!shapeOn && direction === "ltr" && <SuggestedSpacing key={masterId} masterId={masterId} version={version} metrics={{ ascender: asc, descender: desc }} onUse={(list) => run(() => backend.applySpacingSuggestions(masterId, list), "spaced")} />}
            <footer className="words-foot">
              <button type="button" className="link-btn" onClick={onOpenPairs}>{t("All kerning pairs")}</button>
              <button type="button" className="link-btn" onClick={onHelp}>? {t("Help")}</button>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}
