import { useEffect, useMemo, useRef, useState } from "react";
import { attachCursive, cursiveReach } from "../lib/cursive";
import { backend, type FontInfo, type Location, type TextLayout } from "../lib/backend";
import { instancePreviewText } from "../lib/displayGrid";
import { t } from "../lib/i18n";
import { visualOrder } from "../lib/bidi";
import { useZoomKeys, ZOOM_FACTOR } from "../lib/useZoomKeys";
import { DEFAULT_PREVIEW, PREVIEW_BLURS, PREVIEW_SIZES, clampPreviewHeight, loadPreviewHeight, loadPreviewSettings, placeLine, savePreviewHeight, savePreviewSettings, type PreviewPlace, type PreviewSettings } from "../lib/previewPane";

/**
 * The preview pane docked under the Edit View, with a handle to drag its height
 * (also ↑/↓ on the focused handle). The height is remembered.
 */
export function PreviewDock(props: Props) {
  const [height, setHeight] = useState(loadPreviewHeight);
  const available = (el: Element | null) => (el?.parentElement?.clientHeight ?? 600);
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget;
    const dock = handle.parentElement;
    const y0 = e.clientY, h0 = height;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setHeight(clampPreviewHeight(h0 + (y0 - ev.clientY), available(dock)));
    const up = (ev: PointerEvent) => {
      handle.releasePointerCapture(ev.pointerId);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      setHeight((h) => { savePreviewHeight(h); return h; });
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    e.preventDefault();
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const step = (e.shiftKey ? 40 : 10) * (e.key === "ArrowUp" ? 1 : -1);
    const next = clampPreviewHeight(height + step, available(e.currentTarget.parentElement));
    setHeight(next);
    savePreviewHeight(next);
  };
  return (
    <div className="preview-dock" style={{ height }}>
      <div className="preview-resizer" role="separator" aria-orientation="horizontal" aria-valuenow={height} tabIndex={0}
        aria-label={t("Preview height")} title={t("Drag to resize the preview")} onPointerDown={startDrag} onKeyDown={onKey} />
      <PreviewPane {...props} />
    </div>
  );
}

interface Props {
  /** The glyph being edited, for "Center current glyph". */
  current?: string;
  /** Sample text, with /glyphname for glyphs without a character. Empty draws nothing. */
  text: string;
  /** The master being edited: the preview follows it unless another source is picked. */
  masterId: string;
  /** Bumped after every change to the font, so the preview redraws. */
  version: number;
  /** Shows a text field to change the previewed text. */
  onTextChange?: (text: string) => void;
  onOpenGlyph?: (name: string) => void;
  /** Opens the preview in its own window (desktop only). */
  onOpenWindow?: () => void;
  onClose?: () => void;
  /** Extra controls at the end of the bar (the window's pin button). */
  extra?: React.ReactNode;
  /** Shown instead of the glyphs when there is no text to preview. */
  emptyText?: string;
  /** Where the pane is, so the dock and the window remember their own settings. */
  place?: PreviewPlace;
  /** A size for this window only, such as a large one for a single glyph. It isn't saved. */
  startSize?: number;
}

const LINE_GAP = 300;

/**
 * SMO-36 · One line of glyphs at a master or an instance: under the Edit View, and
 * in the separate preview window. The source, size and colours are remembered.
 */
export function PreviewPane({ current, text, masterId, version, onTextChange, onOpenGlyph, onOpenWindow, onClose, extra, emptyText, place = "pane", startSize }: Props) {
  const [settings, setSettings] = useState<PreviewSettings>(() => (startSize ? { ...loadPreviewSettings(place), size: startSize } : loadPreviewSettings(place)));
  const update = (patch: Partial<PreviewSettings>) => setSettings((s) => { const next = { ...s, ...patch }; if (!startSize) savePreviewSettings(next, place); return next; });
  const [info, setInfo] = useState<FontInfo | null>(null);
  // Instances left out of "All instances".
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const bodyRef = useRef<HTMLDivElement>(null);
  // Under the Edit View the keys are the drawing's, unless the pointer or focus is here.
  const zoomRef = useZoomKeys((step) => update({ size: step ? Math.round(Math.min(512, Math.max(8, settings.size * ZOOM_FACTOR ** step))) : startSize ?? DEFAULT_PREVIEW.size }), { shared: place === "pane" });
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => { backend.fontInfo().then(setInfo, () => setInfo(null)); }, [version]);

  // A picked master or instance that no longer exists falls back to the edited master.
  const source = settings.source;
  const target = useMemo((): { master: string; location?: Location } => {
    if (source.startsWith("m:") && info?.masters.some((m) => m.id === source.slice(2))) return { master: source.slice(2) };
    if (source.startsWith("i:")) {
      const inst = info?.instances.find((i) => i.name === source.slice(2));
      if (inst) return { master: masterId, location: inst.location };
    }
    return { master: masterId };
  }, [source, info, masterId]);

  // /Placeholder stands for the glyph being edited, so spacing it can be tried in any context.
  const shownText = useMemo(() => text.replace(/\/Placeholder(?![\w.-])/g, current ? `/${current} ` : ""), [text, current]);
  const sourceLabel = (v: string) => (v === "" ? t("Master being edited") : v.startsWith("m:") ? info?.masters.find((m) => m.id === v.slice(2))?.name ?? v : t("Instance: {name}", { name: v.slice(2) }));

  return (
    <section ref={zoomRef} className={`preview-pane${settings.invert ? " is-inverted" : ""}`} aria-label={t("Preview")}>
      <div className="preview-pane-bar">
        {onTextChange && (
          <input className="text-input preview-pane-text" value={text} dir="auto" spellCheck={false} aria-label={t("Preview text")}
            placeholder={t("Type text, or /glyphname")} onChange={(e) => onTextChange(e.target.value)} />
        )}
        {onTextChange && current && (
          <button type="button" className="btn btn-secondary btn-sm" title={t("Insert /Placeholder: it shows the glyph you are editing")}
            onClick={() => onTextChange(`${text}${text && !text.endsWith(" ") ? " " : ""}/Placeholder `)}>{t("Placeholder")}</button>
        )}
        <select className="select" aria-label={t("Preview master or instance")} value={source} title={sourceLabel(source)} onChange={(e) => update({ source: e.target.value })}>
          <option value="">{t("Master being edited")}</option>
          {(info?.masters.length ?? 0) > 1 && <optgroup label={t("Masters")}>
            {info?.masters.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name}</option>)}
          </optgroup>}
          {(info?.instances.length ?? 0) > 0 && <optgroup label={t("Instances")}>
            {info?.instances.map((i) => <option key={i.name} value={`i:${i.name}`}>{i.name}</option>)}
          </optgroup>}
        </select>
        <select className="select" aria-label={t("Preview size")} value={settings.size} onChange={(e) => update({ size: Number(e.target.value) })}>
          {(PREVIEW_SIZES.includes(settings.size) ? PREVIEW_SIZES : [...PREVIEW_SIZES, settings.size].sort((a, b) => a - b)).map((s) => <option key={s} value={s}>{s} px</option>)}
        </select>
        <button type="button" className={`btn btn-secondary btn-sm${settings.invert ? " is-on" : ""}`} aria-pressed={settings.invert}
          title={t("White on black")} onClick={() => update({ invert: !settings.invert })}>{t("Invert")}</button>
        <button type="button" className={`btn btn-secondary btn-sm${settings.flip ? " is-on" : ""}`} aria-pressed={settings.flip}
          title={t("Mirror the preview left to right")} onClick={() => update({ flip: !settings.flip })}>{t("Flip")}</button>
        <select className="select" aria-label={t("Blur")} value={settings.blur} onChange={(e) => update({ blur: Number(e.target.value) })}>
          {PREVIEW_BLURS.map((b) => <option key={b} value={b}>{b === 0 ? t("No blur") : t("Blur {n} px", { n: b })}</option>)}
        </select>
        {current && (
          <button type="button" className={`btn btn-secondary btn-sm${settings.center ? " is-on" : ""}`} aria-pressed={settings.center}
            title={t("Keep the glyph being edited in the middle")} onClick={() => update({ center: !settings.center })}>{t("Center glyph")}</button>
        )}
        {(info?.instances.length ?? 0) > 0 && (
          <button type="button" className={`btn btn-secondary btn-sm${settings.allInstances ? " is-on" : ""}`} aria-pressed={settings.allInstances}
            onClick={() => update({ allInstances: !settings.allInstances })}>{t("All instances")}</button>
        )}
        <span className="spacer" />
        {extra}
        {onOpenWindow && <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenWindow} title={t("Show the preview in its own window, for example on a second display")}>{t("Open in Window")}</button>}
        {onClose && (
          <button type="button" className="icon-btn" aria-label={t("Hide preview")} title={t("Hide preview")} onClick={onClose}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        )}
      </div>
      {settings.allInstances && (info?.instances.length ?? 0) > 0 && (
        <div className="preview-instances">
          {info?.instances.map((i) => (
            <button key={i.name} type="button" className={`btn btn-secondary btn-sm${hidden.has(i.name) ? "" : " is-on"}`} aria-pressed={!hidden.has(i.name)}
              onClick={() => setHidden((h) => { const next = new Set(h); if (!next.delete(i.name)) next.add(i.name); return next; })}>{i.name}</button>
          ))}
        </div>
      )}
      {/* Dragging pans a line that is wider or taller than the pane. */}
      <div className="preview-pane-body" ref={bodyRef} role="presentation"
        onPointerDown={(e) => {
          const el = bodyRef.current;
          if (el && e.button === 0) pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
        }}
        onPointerMove={(e) => {
          const el = bodyRef.current, p = pan.current;
          if (!el || !p || !(e.buttons & 1)) return;
          el.scrollLeft = p.left - (e.clientX - p.x);
          el.scrollTop = p.top - (e.clientY - p.y);
        }}
        onPointerUp={() => { pan.current = null; }}>
        <div style={{ transform: settings.flip ? "scaleX(-1)" : undefined, filter: settings.blur ? `blur(${settings.blur}px)` : undefined }}>
          {settings.allInstances && (info?.instances.length ?? 0) > 0
            ? info?.instances.filter((i) => !hidden.has(i.name)).map((i, n) => (
              <PreviewLine key={`${n}:${i.name}`} label={i.name} text={instancePreviewText(i.customParameters) ?? shownText} master={masterId} location={i.location} version={version} size={settings.size} onOpenGlyph={onOpenGlyph} emptyText={emptyText} center={settings.center ? current : undefined} />
            ))
            : <PreviewLine text={shownText} master={target.master} location={target.location} version={version} size={settings.size} onOpenGlyph={onOpenGlyph} emptyText={emptyText} center={settings.center ? current : undefined} />}
        </div>
      </div>
    </section>
  );
}

/** One line of the preview at a master or a location. */
export function PreviewLine({ label, text, master, location, version, size, onOpenGlyph, emptyText, center }: {
  label?: string;
  text: string;
  master: string;
  location?: Location;
  version: number;
  size: number;
  onOpenGlyph?: (name: string) => void;
  emptyText?: string;
  /** A glyph to scroll to the middle. */
  center?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [loaded, setLayout] = useState<TextLayout | null>(null);
  const layout = text.trim() ? loaded : null;
  const at = JSON.stringify(location ?? null);
  useEffect(() => {
    if (!text.trim()) return;
    let live = true;
    const id = setTimeout(() => {
      backend.textLayout(text, master, JSON.parse(at) ?? undefined).then((l) => { if (live) setLayout(l); }, () => { if (live) setLayout(null); });
    }, 40);
    return () => { live = false; clearTimeout(id); };
  }, [text, master, at, version]);

  const sc = size / 1000;
  // "Preview Ascender" and "Preview Descender" set the room a line gets.
  const asc = layout?.previewAscender ?? layout?.metrics.ascender ?? 800;
  const desc = layout?.previewDescender ?? layout?.metrics.descender ?? -200;
  const drawn = useMemo(() => {
    if (!layout) return { paths: [] as { key: string; d: string; x: number; y: number; name: string }[], width: 0, rise: 0, drop: 0 };
    const paths: { key: string; d: string; x: number; y: number; name: string }[] = [];
    let offset = 0;
    const chains = layout.lines.map((line) => attachCursive(line.map((it) => (it.type === "glyph" ? it : null))));
    layout.lines.forEach((line, li) => {
      const joined = chains[li];
      const items = line.map((it, i) => (it.type === "glyph" ? { width: joined[i].adv, kern: it.kern, rtl: it.rtl } : { width: 500, kern: 0, rtl: it.rtl }));
      // The paragraph direction follows the first glyph, as in the text tab.
      const order = visualOrder(line.map((it) => it.rtl), line.find((it) => it.type === "glyph")?.rtl ?? false);
      const placed = placeLine(items, order, sc);
      line.forEach((it, i) => {
        if (it.type === "glyph" && it.svg) paths.push({ key: `${li}:${i}`, d: it.svg, x: offset + placed.x[i] + joined[i].dx * sc, y: joined[i].dy * sc, name: it.name });
      });
      offset += placed.width + LINE_GAP * sc;
    });
    return { paths, width: Math.max(0, offset - LINE_GAP * sc), ...cursiveReach(chains) };
  }, [layout, sc]);

  const height = Math.ceil((asc - desc + drawn.rise + drawn.drop) * sc) + 8;

  useEffect(() => {
    if (center) svg.current?.querySelector(`[data-glyph="${CSS.escape(center)}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [center, drawn]);

  if (drawn.paths.length === 0) return <p className="k-caption muted preview-pane-empty">{text.trim() ? t("Nothing drawn here yet") : emptyText ?? t("Type text to preview it.")}</p>;
  return (
    <div className="preview-line">
      {label && <span className="k-caption muted">{label}</span>}
      <svg ref={svg} width={Math.max(1, drawn.width) + 32} height={height} aria-label={t("Preview of {text}", { text })}
        onDoubleClick={(e) => { const n = (e.target as Element).getAttribute("data-glyph"); if (n) onOpenGlyph?.(n); }}>
        {drawn.paths.map((p) => (
          <path key={p.key} d={p.d} data-glyph={p.name} transform={`translate(${16 + p.x} ${(asc + drawn.rise) * sc + 4 - p.y}) scale(${sc} ${-sc})`}>
            <title>{p.name}</title>
          </path>
        ))}
      </svg>
    </div>
  );
}
