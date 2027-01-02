import { useEffect, useRef, useState, type RefObject } from "react";
import { backend, errorMessage, type DrawingPreview, type DrawingsResult, type Existing, type FontView, type PluginInfo } from "../lib/backend";
import { pickImages, pickImportFolder, pickSvgFiles } from "../lib/desktop";
import { fileName } from "../lib/imageDrop";
import { t, tn, translateMessage } from "../lib/i18n";
import { addable, fitFor, kindOf, letterBox, matchGlyph, type Fit, type HeightName, type ImportKind } from "../lib/importMatch";
import { Segmented } from "./ui/Segmented";

export interface ImportRequest {
  kind: ImportKind;
  /** Files to start with, as dropped or chosen. */
  paths?: string[];
}

interface Props {
  request: ImportRequest;
  font: FontView | null;
  /** The glyph pasted SVG goes into to begin with. */
  glyph: string | null;
  plugins: PluginInfo[];
  /** Set while the page is up: files dropped on the window come here. */
  drop: RefObject<((paths: string[]) => void) | null>;
  onCancel: () => void;
  onChooseFont: (folder: boolean) => void;
  onFontPath: (path: string) => void;
  onMetrics: (path?: string) => void;
  onFeatures: (path?: string) => void;
  onPlugin: (plugin: PluginInfo) => void;
  onDrawings: (result: DrawingsResult) => void;
  onPictures: (drops: { glyph: string; file: string }[]) => Promise<void>;
}

interface Row {
  key: number;
  path?: string;
  text?: string;
  glyph: string;
}

interface Options {
  fit: Fit;
  asDrawn: boolean;
  direction: boolean;
  extremes: boolean;
  existing: Existing;
  backup: boolean;
}

const STORAGE_KEY = "kernest.importDrawings";
const DEFAULTS: Options = { fit: "height", asDrawn: false, direction: true, extremes: true, existing: "background", backup: true };

function savedOptions(): Options {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

const heightLabels = (): Record<HeightName, string> => ({
  "Cap height": t("Cap height"),
  "x-height": t("x-height"),
  "Ascender": t("Ascender"),
  "Ascender to descender": t("Ascender to descender"),
  "x-height to descender": t("x-height to descender"),
});

/** The Import: what to bring in on one side, and what will happen on the other (SMO-542). */
/** The picture beside each kind of thing to import. */
const KIND_ICONS: Record<ImportKind, string> = {
  font: "M12 4 3 9l9 5 9-5zM3 15l9 5 9-5",
  drawings: "M12 3l6 10-6 8-6-8zM12 13v8",
  pictures: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
  metrics: "M5 19 19 5M5 10v9h9M19 14V5h-9",
  features: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z",
  folder: "M5 12h.01M12 12h.01M19 12h.01",
};

export function ImportPage({ request, font, glyph, plugins, drop, onCancel, onChooseFont, onFontPath, onMetrics, onFeatures, onPlugin, onDrawings, onPictures }: Props) {
  const [kind, setKind] = useState<ImportKind>(request.kind);
  const [drawings, setDrawings] = useState<Row[]>([]);
  const [pictures, setPictures] = useState<Row[]>([]);
  const [previews, setPreviews] = useState<Record<number, DrawingPreview>>({});
  const [options, setOptions] = useState(savedOptions);
  const [paste, setPaste] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = useRef(0);
  const page = useRef<HTMLDivElement>(null);

  const rows = kind === "pictures" ? pictures : drawings;
  const setRows = kind === "pictures" ? setPictures : setDrawings;
  const byName = new Map(font?.glyphs.map((g) => [g.name, g]));

  function add(paths: string[], glyphs = font?.glyphs ?? []) {
    const make = (path: string): Row => ({ key: next.current++, path, glyph: matchGlyph(path, glyphs) });
    const art = paths.filter((p) => kindOf(p) === "drawings").map(make);
    const images = paths.filter((p) => kindOf(p) === "pictures").map(make);
    if (art.length) setDrawings((old) => [...old.filter((r) => !art.some((a) => a.path === r.path)), ...art]);
    if (images.length) setPictures((old) => [...old.filter((r) => !images.some((a) => a.path === r.path)), ...images]);
  }

  /** Takes files of any kind: drawings and pictures are listed, the rest opened. */
  function take(paths: string[]) {
    setError(null);
    const first = paths[0];
    if (!first) return;
    const what = kindOf(first);
    if (what === "font") return onFontPath(first);
    if (!font) return setError(t("Open a font first."));
    setKind(what);
    if (what === "metrics") return onMetrics(first);
    if (what === "features") return onFeatures(first);
    add(paths);
  }

  useEffect(() => {
    drop.current = take;
    return () => { drop.current = null; };
  });
  // Files the page was opened with.
  const opened = useRef<ImportRequest | null>(null);
  useEffect(() => {
    if (opened.current === request) return;
    opened.current = request;
    setKind(request.kind);
    if (request.paths) add(request.paths);
  });
  useEffect(() => { page.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The menu bar stays usable, so only keys meant for the page are answered.
      // A dialog over the page takes its own Escape.
      if (e.key !== "Escape" || document.querySelector(".scrim") || (document.activeElement !== document.body && !page.current?.contains(document.activeElement))) return;
      e.stopPropagation();
      if (paste !== null) setPaste(null);
      else onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel, paste]);

  // A small drawing of each file, read once.
  const unread = drawings.filter((r) => !previews[r.key]);
  const unreadKeys = unread.map((r) => r.key).join();
  useEffect(() => {
    if (!unread.length) return;
    backend.previewDrawings(unread.map((r) => ({ path: r.path, text: r.text, glyph: "" }))).then(
      (list) => setPreviews((old) => ({ ...old, ...Object.fromEntries(unread.map((r, i) => [r.key, list[i]])) })),
      (e) => setError(errorMessage(e)),
    );
  }, [unreadKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  async function chooseFolder() {
    const folder = await pickImportFolder();
    if (!folder) return;
    // A .ufo or .glyphspackage is a font that happens to be a folder.
    if (/\.(ufo|glyphspackage|kernest)$/i.test(folder)) return onFontPath(folder);
    try {
      const files = (await backend.listImportFiles(folder)).filter((f) => kindOf(f) === "drawings" || kindOf(f) === "pictures");
      if (!font) return setError(t("Open a font first."));
      if (!files.length) return setError(t("There are no drawings or pictures in this folder."));
      setError(null);
      add(files);
      setKind(kindOf(files[0]));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function change(patch: Partial<Options>) {
    setOptions((old) => {
      const value = { ...old, ...patch };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* the choice just isn't remembered */ }
      return value;
    });
  }

  const ready = rows.filter((r) => (kind === "pictures" ? byName.has(r.glyph) : (byName.has(r.glyph) || addable(r.glyph)) && !previews[r.key]?.error));

  async function run() {
    if (!font || !ready.length) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === "pictures") await onPictures(ready.map((r) => ({ glyph: r.glyph, file: r.path! })));
      else {
        const { fit, ...rest } = options;
        const character = (name: string) => byName.get(name)?.character ?? (name.length === 1 ? name : "");
        onDrawings(await backend.importDrawings(ready.map((r) => ({ path: r.path, text: r.text, glyph: r.glyph, fit: fitFor(fit, character(r.glyph), font.metrics, font.unitsPerEm) })), font.masterId, rest));
      }
    } catch (e) {
      setError(translateMessage(errorMessage(e)));
      setBusy(false);
    }
  }

  const kinds: [ImportKind, string, string][] = [
    ["font", t("A whole font"), ".glyphs, .glyphspackage, .ufo, .designspace, .otf, .ttf, .ttc, .woff2, .pfb"],
    ["drawings", t("Drawings"), t("SVG, PDF, EPS, or paste SVG text")],
    ["pictures", t("Pictures to trace"), t("PNG, JPEG, GIF. a.png goes to a")],
    ["metrics", t("Spacing and kerning"), t("A metrics file for this font")],
    ["features", t("OpenType features"), t("A .fea file, merged with yours")],
    ["folder", t("A folder of files"), t("Sorted by file name")],
  ];
  const needsFont = (id: ImportKind) => !font && id !== "font" && id !== "folder";

  const chooser = (title: string, text: string, ...buttons: [string, () => void][]) => (
    <div className="import-choose">
      <h2>{title}</h2>
      <p className="muted">{text}</p>
      <div className="row">{buttons.map(([label, onClick], i) => <button key={label} type="button" className={`btn ${i ? "btn-secondary" : "btn-primary"}`} onClick={onClick}>{label}</button>)}</div>
    </div>
  );

  const addFiles = async () => add(await (kind === "pictures" ? pickImages() : pickSvgFiles()));
  const table = (
    <>
      <div className="row">
        <div>
          <h2>{kind === "pictures"
            ? tn(rows.length, "{n} picture to trace", "{n} pictures to trace")
            : tn(rows.length, "{n} drawing", "{n} drawings")} → {tn(new Set(ready.map((r) => r.glyph)).size, "{n} glyph", "{n} glyphs")}</h2>
          <p className="k-caption muted">{t("Matched by file name. Change any match before you import.")}</p>
        </div>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={addFiles}>{t("Add files…")}</button>
        {kind === "drawings" && <button type="button" className="btn btn-secondary" aria-expanded={paste !== null} onClick={() => setPaste(paste === null ? "" : null)}>{t("Paste SVG")}</button>}
      </div>
      {paste !== null && kind === "drawings" && (
        <div className="import-paste">
          <textarea className="text-input svg-paste" rows={5} autoFocus value={paste} aria-label={t("SVG or EPS text")} placeholder={t("Paste SVG or EPS copied from Figma, Illustrator or another vector editor.")} onChange={(e) => setPaste(e.target.value)} />
          <button type="button" className="btn btn-secondary" disabled={!paste.trim()} onClick={() => { setDrawings((old) => [...old, { key: next.current++, text: paste, glyph: glyph ?? "" }]); setPaste(null); }}>{t("Add to the list")}</button>
        </div>
      )}
      {rows.length > 0 && (
        <table className="import-table">
          <thead><tr>
            <th scope="col"><span className="sr-only">{t("Preview")}</span></th>
            <th scope="col">{t("File")}</th>
            <th scope="col">{t("Goes to")}</th>
            {kind === "drawings" && <th scope="col">{t("Size")}</th>}
            <th scope="col">{t("If it already exists")}</th>
            <th scope="col"><span className="sr-only">{t("Remove")}</span></th>
          </tr></thead>
          <tbody>
            {rows.map((r) => {
              const found = byName.get(r.glyph);
              const preview = kind === "drawings" ? previews[r.key] : undefined;
              const label = r.path ? fileName(r.path) : t("Pasted SVG");
              const box = preview?.bounds;
              return (
                <tr key={r.key}>
                  <td className="import-thumb">{box && box[3] > 0 ? <svg viewBox={`${box[0]} ${-box[1] - box[3]} ${Math.max(box[2], 1)} ${box[3]}`} aria-hidden="true"><path d={preview!.d} transform="scale(1 -1)" /></svg> : null}</td>
                  <td><bdi>{label}</bdi>{preview?.error && <span className="k-caption import-error">{translateMessage(preview.error)}</span>}</td>
                  <td><input className="k-code" list="import-glyphs" value={r.glyph} aria-label={t("Glyph for {name}", { name: label })} onChange={(e) => setRows((old) => old.map((o) => (o.key === r.key ? { ...o, glyph: e.target.value } : o)))} /></td>
                  {kind === "drawings" && <td>{options.fit === "height" ? heightLabels()[letterBox(found?.character ?? r.glyph, font!.metrics).name] : options.fit === "em" ? t("Em") : t("As drawn")}</td>}
                  <td>{found?.locked
                    ? <span className="pill pill-warning">{t("Locked, will be skipped")}</span>
                    : !found
                      ? <span className="pill pill-warning">{kind === "drawings" && addable(r.glyph) ? t("Not in this font: it will be added") : t("Choose a glyph")}</span>
                      : kind === "pictures"
                        ? t("Placed behind the outline")
                        : found.svg ? <span className="pill pill-warning">{t("Has a drawing")}</span> : t("Empty, nothing to lose")}</td>
                  <td><button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: label })} title={t("Remove")} onClick={() => setRows((old) => old.filter((o) => o.key !== r.key))}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <datalist id="import-glyphs">{font?.glyphs.map((g) => <option key={g.name} value={g.name} />)}</datalist>
      {kind === "drawings" && (
        <div className="import-options">
          <fieldset>
            <legend>{t("Placement")}</legend>
            <div className="import-choice"><span>{t("Fit to")}</span><Segmented label={t("Fit to")} value={options.fit} onChange={(fit: Fit) => change({ fit })} options={[{ value: "height", label: t("Letter height") }, { value: "keep", label: t("Keep size") }, { value: "em", label: t("Em") }]} /></div>
            <div className="import-choice"><span>{t("Position")}</span><Segmented label={t("Position")} value={options.fit === "keep" && options.asDrawn ? "drawn" : "baseline"} onChange={(v: string) => change(v === "drawn" ? { fit: "keep", asDrawn: true } : { asDrawn: false })} options={[{ value: "baseline", label: t("On baseline") }, { value: "drawn", label: t("As drawn") }]} /></div>
            <label className="import-switch"><span>{t("Correct path direction")}</span><input type="checkbox" role="switch" className="switch" aria-checked={options.direction} checked={options.direction} onChange={(e) => change({ direction: e.target.checked })} /></label>
            <label className="import-switch"><span>{t("Add points at extremes")}</span><input type="checkbox" role="switch" className="switch" aria-checked={options.extremes} checked={options.extremes} onChange={(e) => change({ extremes: e.target.checked })} /></label>
          </fieldset>
          <fieldset>
            <legend>{t("When a glyph has a drawing")}</legend>
            <Segmented label={t("When a glyph has a drawing")} value={options.existing} onChange={(existing: Existing) => change({ existing })} options={[{ value: "replace", label: t("Replace") }, { value: "background", label: t("Put in background") }, { value: "skip", label: t("Skip") }]} />
            <p className="k-caption muted">{t("Undo brings every old drawing back in one step.")}</p>
            <label className="import-switch"><span>{t("Keep a backup layer")}</span><input type="checkbox" role="switch" className="switch" aria-checked={options.backup && options.existing !== "skip"} checked={options.backup && options.existing !== "skip"} disabled={options.existing === "skip"} onChange={(e) => change({ backup: e.target.checked })} /></label>
          </fieldset>
        </div>
      )}
    </>
  );

  return (
    <div ref={page} className="import-page" tabIndex={-1} role="region" aria-labelledby="import-page-title">
      <nav className="import-kinds" aria-label={t("What to import")}>
        <h1 id="import-page-title">{t("Import")}</h1>
        <p className="muted">{t("Drop anything. Kernest works out what it is.")}</p>
        {kinds.map(([id, title, caption]) => (
          <button key={id} type="button" className={`import-kind${kind === id ? " is-selected" : ""}`} aria-current={kind === id ? "true" : undefined} disabled={needsFont(id)} title={needsFont(id) ? t("Open a font first.") : undefined} onClick={() => { setKind(id); setError(null); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d={KIND_ICONS[id]} /></svg>
            <span><strong>{title}</strong><small>{id === "font" ? <bdi dir="ltr">{caption}</bdi> : caption}</small></span>
          </button>
        ))}
        <span className="spacer" />
        {font && plugins.map((p) => <button key={p.id} type="button" className="btn btn-link" onClick={() => onPlugin(p)}>{t("Import with {name}…", { name: p.name })}</button>)}
        <p className="k-caption muted">{t("Plug-ins can add more file types.")}</p>
      </nav>
      <section className="import-main">
        {kind === "font" && chooser(t("A whole font"), t("Opens a font source or a compiled font as a new, unsaved Kernest font. The original file is not changed."), [t("Choose a file…"), () => onChooseFont(false)], [t("Choose a folder…"), () => onChooseFont(true)])}
        {kind === "folder" && chooser(t("A folder of files"), t("Lists a folder's drawings and pictures, matched by file name."), [t("Choose a folder…"), chooseFolder])}
        {kind === "metrics" && chooser(t("Spacing and kerning"), t("Widths, sidebearings and kerning from a metrics file, an AFM file or another font. You choose what to take before anything changes."), [t("Choose a file…"), () => onMetrics()])}
        {kind === "features" && chooser(t("OpenType features"), t("Reads a .fea file and shows what it would change before merging it with yours."), [t("Choose a file…"), () => onFeatures()])}
        {(kind === "drawings" || kind === "pictures") && font && table}
        {error && <p role="alert" className="notice notice-danger k-label">{error}</p>}
      </section>
      <footer className="import-footer">
        <span className="k-caption muted">{t("After importing, a short report lists anything that could not be kept.")}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-link" onClick={onCancel}>{t("Cancel")}</button>
        {(kind === "drawings" || kind === "pictures") && <button type="button" className="btn btn-primary" disabled={busy || !ready.length} onClick={run}>{kind === "pictures"
          ? tn(ready.length, "Place {n} picture", "Place {n} pictures")
          : tn(ready.length, "Import {n} drawing", "Import {n} drawings")}</button>}
      </footer>
    </div>
  );
}
