// The Export screen (SMO-540): where the font will be used, the files that
// makes, and what happens afterwards. The work is in useExport.
import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { backend, errorMessage, isTauri, type DocStatus, type ExportedFile, type ExportFormats, type PlannedFile, type UfoExportReport } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";
import { useFace } from "../lib/useFace";
import { kb, useExport, WOFF_LABEL } from "../lib/useExport";
import { FolderIcon } from "./Icons";
import { QualityDialog } from "./QualityDialog";
import { QuickCheckCard } from "./QuickCheckCard";
import { FullCheckScreen } from "./FullCheckScreen";
import { ReadyScreen } from "./ReadyScreen";
import { Switch } from "./ui/Switch";

const SOURCE_KEY = "kernest.exportSource";
const AFTER_KEY = "kernest.afterExport";
const DESIGNSPACE = "font.designspace";

interface After { install: boolean; browser: boolean; folder: boolean }
const AFTER: After = { install: true, browser: false, folder: true };

function load<T>(key: string, fallback: T): T {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
    return saved === null ? fallback : typeof fallback === "object" ? { ...fallback, ...saved } : saved;
  } catch {
    return fallback;
  }
}

function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A convenience only.
  }
}

const ICONS = {
  computer: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  web: "M3 12h18M12 3v4M12 17v4",
  print: "M12 3l6 9a6 6 0 1 1-12 0l6-9z",
  variable: "M5 19L19 5M9 5h10v10M15 19H5V9",
  source: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4",
};

function Use({ icon, title, hint, tag, pressed, disabled, onClick }: { icon: keyof typeof ICONS; title: string; hint: string; tag: string; pressed: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`exs-use${pressed ? " is-selected" : ""}`} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[icon]} /></svg>
      <span className="exs-use-text"><strong>{title}</strong><small className="k-caption muted">{hint}</small></span>
      <span className="exs-tag">{tag}</span>
    </button>
  );
}

/** Where a file of this format goes. */
const purpose = (format: string) => (format === "ttf" ? t("Computer") : format === "woff2" || format === "woff" ? t("Web") : t("Print"));

interface Props {
  fontPath: string | null;
  version: number;
  masterId: string;
  /** False while its tab is behind another. */
  visible: boolean;
  onChanged: (status: DocStatus) => void;
  onExported: () => void;
  onFontInfo: () => void;
  onGlyph: (name: string) => void;
  onExportUfo: () => void;
  onSaveGlyphs: () => void;
  onUpdateSpacing: () => void;
  onAddDesigner: () => void;
}

const NONE: string[] = [];

export function ExportScreen({ fontPath, version, masterId, visible, onChanged, onExported, onFontInfo, onGlyph, onExportUfo, onSaveGlyphs, onUpdateSpacing, onAddDesigner }: Props) {
  const x = useExport({ fontPath, version, onChanged, onExported, variableAlone: true });
  const { info, formats, setFormat, used, usedStatics, wantVariable, allInstances, selectedInstances, busy, report, everyFont } = x;
  const [source, setSource] = useState(() => load(SOURCE_KEY, false));
  const [after, setAfter] = useState(() => load(AFTER_KEY, AFTER));
  const [planned, setPlan] = useState<PlannedFile[]>([]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [ufo, setUfo] = useState<UfoExportReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [naming, setNaming] = useState(false);
  // For this export only, so it isn't remembered.
  const [leaveEmpty, setLeaveEmpty] = useState(false);
  const [fullCheck, setFullCheck] = useState(false);
  // What the last export wrote, while the ready screen shows it.
  const [ready, setReady] = useState<{ files: ExportedFile[]; own: ExportedFile[]; web: ExportedFile[]; sources: number; warnings: string[]; folder: string } | null>(null);
  const [sample, setSample] = useState<string[]>([]);
  const [faceError, setFaceError] = useState("");
  const family = useFace(masterId, undefined, version, visible, setFaceError);

  const instances = allInstances ? "" : JSON.stringify(selectedInstances);
  const empty = x.nothing;
  // Export all asks each font for its own variable font, as the export does.
  const variable = everyFont ? x.variable : wantVariable;
  useEffect(() => {
    if (!visible || empty) return;
    let live = true;
    backend.exportPlan(variable, usedStatics, used, instances ? JSON.parse(instances) : [], everyFont).then((files) => { if (live) setPlan(files); }, () => { if (live) setPlan([]); });
    return () => { live = false; };
  }, [visible, version, empty, variable, usedStatics, used.ttf, used.otf, used.woff2, used.woff, used.afm, instances, everyFont, x.others, x.seen]); // eslint-disable-line react-hooks/exhaustive-deps

  // A few of the font's own letters: a missing one would be drawn by another font.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    backend.fontView(masterId || undefined).then((v) => {
      if (!live) return;
      const drawn = new Set(v.glyphs.flatMap((g) => (g.character && g.lsb !== null ? [g.character] : [])));
      const line = (word: string, fits: RegExp) => {
        const own = [...word].filter((c) => drawn.has(c)).join("");
        return own.length > 1 ? own : [...drawn].filter((c) => fits.test(c)).slice(0, word.length).join("");
      };
      setSample([line("HILT", /\p{Lu}/u), line("humour", /\p{Ll}/u)].filter(Boolean));
    }, () => {});
    return () => { live = false; };
  }, [visible, masterId, version]);

  const plan = empty ? [] : planned;
  const chosen = plan.filter((f) => everyFont || !skipped.has(f.file));
  const sources = source ? 1 : 0;
  const count = chosen.length + sources;
  const desktop = chosen.some((f) => f.format === "ttf" || f.format === "otf");
  const web = chosen.some((f) => f.format === "woff2" || f.format === "woff");
  // By path inside the export folder, as the list names them.
  const folder = x.dir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  const inside = (path: string) => path.replace(/\\/g, "/").slice(folder.length + 1);
  const sizes = new Map((report?.files ?? []).map((f) => [inside(f.path), f.bytes]));
  const written = (report?.files.length ?? 0) + (ufo?.files.length ? 1 : 0);
  const styles = usedStatics ? x.staticStyles : [];

  const change = (patch: Partial<After>) => setAfter((a) => { const next = { ...a, ...patch }; keep(AFTER_KEY, next); return next; });

  async function exportAll() {
    setUfo(null);
    setReady(null);
    x.reset();
    const result = chosen.length ? await x.run([...skipped], leaveEmpty) : null;
    if (chosen.length && !result) return;
    let first = result?.files[0]?.path;
    let written = 0;
    let complete = !result?.problems.length;
    if (source) {
      // A failure here is shown; fonts already written still get the steps below.
      const sourceResult = await x.runSource();
      complete &&= !!sourceResult && !sourceResult.problems.length;
      if (sourceResult) {
        written = sourceResult.files.length;
        setUfo(sourceResult);
        first ??= sourceResult.files[sourceResult.files.length - 1];
      }
    }
    if (!first) return;
    if (result) {
      // The preview is named after one font: with all open fonts exported, it shows this one.
      let shown = web ? result.files.filter((f) => f.format === "woff2" || f.format === "woff") : [];
      let mine = result.files;
      if (everyFont) {
        const own = await backend.exportPlan(variable, usedStatics, used).then((files) => new Set(files.map((f) => f.file)), (e) => { x.setError(errorMessage(e)); return new Set<string>(); });
        shown = shown.filter((f) => own.has(inside(f.path)));
        mine = mine.filter((f) => own.has(inside(f.path)));
      }
      await x.after(result.files, { install: after.install && desktop, preview: after.browser ? shown : [] });
      // A font that couldn't be built is reported on the Export screen, not called ready.
      if (complete && result.files.length) setReady({ files: result.files, own: mine, web: shown, sources: written, warnings: result.warnings, folder: x.dir.trim() });
    }
    if (after.folder) revealItemInDir(first).catch((e) => x.setError(errorMessage(e)));
  }

  const toggle = (key: "ttf" | "otf") => setFormat(key, !formats[key]);
  const toggleWeb = () => x.setFormats((f) => (f.woff2 || f.woff ? { ...f, woff2: false, woff: false } : { ...f, woff2: true }));
  const option = (key: keyof ExportFormats, label: string, hint?: string, disabled?: boolean, on = formats[key] === true) => (
    <Switch label={label} hint={hint} checked={on} disabled={busy || disabled} onChange={(v) => setFormat(key, v)} />
  );
  // "Kernest will" is drawn without the explanations: they are on the row's tooltip.
  const will = (key: keyof ExportFormats, label: string, hint?: string, disabled?: boolean, on = formats[key] === true) => (
    <div title={hint}><Switch label={label} checked={on} disabled={busy || disabled} onChange={(v) => setFormat(key, v)} /></div>
  );

  if (checking && report && info) return <QualityDialog files={report.files} familyName={info.familyName} glyphNames={info.glyphOrder} onClose={() => setChecking(false)} onFontInfo={onFontInfo} onGlyph={onGlyph} />;
  if (fullCheck && info) return <FullCheckScreen version={version} visible={visible} variable={x.wantVariable} statics={x.usedStatics} formats={x.used} instances={x.allInstances ? NONE : x.selectedInstances}
    leaveEmpty={leaveEmpty} familyName={info.familyName} glyphNames={info.glyphOrder} onLeaveEmpty={setLeaveEmpty} onChanged={onChanged} onGlyph={onGlyph} onAddDesigner={onAddDesigner} onBack={() => setFullCheck(false)} />;

  if (ready && info) return <ReadyScreen familyName={info.familyName} sampleOwn={info.names.sampleText} folder={ready.folder} files={ready.files} ownFiles={ready.own} webFiles={ready.web} sources={ready.sources} masterId={masterId}
    busy={busy} error={x.error} note={x.installNote} warnings={ready.warnings} onCheck={() => setChecking(true)} onError={x.setError} onBack={() => setReady(null)}
    onInstall={() => { x.setError(null); if (ready.files.some((f) => f.format === "ttf" || f.format === "otf")) x.after(ready.files, { install: true, preview: [] }); else x.trial("user", true); }}
    onTestInstall={() => { x.trial("test", true); }}
    onTestPage={() => { x.setError(null); if (ready.web.length) x.after([], { install: false, preview: ready.web }); else x.trial("web", true); }} />;

  return (
    <div className="export-screen">
      <div className="exs-columns">
        <section className="exs-uses" aria-labelledby="exs-where">
          <h2 id="exs-where" className="k-subtitle">{t("Where will you use it?")}</h2>
          <Use icon="computer" title={t("On my computer")} hint={t("Windows, Figma, Office")} tag="TTF" pressed={formats.ttf} disabled={busy} onClick={() => toggle("ttf")} />
          <Use icon="web" title={t("On a website")} hint={t("Small files for browsers")} tag="WOFF2" pressed={formats.woff2 || formats.woff === true} disabled={busy} onClick={toggleWeb} />
          <Use icon="print" title={t("For print and Adobe apps")} hint={t("Smooth curves")} tag="OTF" pressed={formats.otf} disabled={busy} onClick={() => toggle("otf")} />
          <Use icon="variable" title={t("As one variable font")} hint={!x.canVariable || info?.incompatible ? x.variableNote : t("Every master in one file")} tag="VAR" pressed={wantVariable} disabled={busy || !x.canVariable} onClick={() => x.setVariable(!wantVariable)} />
          <Use icon="source" title={t("To share with other font apps")} hint={t("UFO and designspace, or .glyphs")} tag={t("Source")} pressed={source} disabled={busy} onClick={() => { keep(SOURCE_KEY, !source); setSource(!source); }} />

          <div className="exs-set">
            <label className="k-caption muted" htmlFor="exs-preset">{t("Saved set")}</label>
            <select id="exs-preset" className="select" value={x.selectedPreset} disabled={busy} onChange={(e) => x.choosePreset(e.target.value)}>
              <option value="">{t("Custom settings")}</option>
              {info?.exportPresets.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
            <button type="button" className="btn btn-secondary btn-sm" aria-expanded={naming} disabled={busy || !info} onClick={() => setNaming((n) => !n)}>{t("Save")}</button>
          </div>
          {naming && (
            <form className="exs-set" onSubmit={(e) => { e.preventDefault(); x.savePreset(); }}>
              <input className="text-input" autoFocus maxLength={64} aria-label={t("Preset name")} placeholder={t("Preset name")} value={x.presetName} disabled={busy} onChange={(e) => x.setPresetName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setNaming(false); }} />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || x.nothing}>{t("Save preset")}</button>
              <button type="button" className="btn btn-danger btn-sm" disabled={busy || !x.selectedPreset} onClick={() => x.savePreset(true)}>{t("Remove preset")}</button>
              <p className="k-caption muted">{t("Presets are saved in this font and shared with the command line. Save preset keeps your current choices.")}</p>
            </form>
          )}
        </section>

        <div className="exs-main">
          <header>
            <h2 className="k-subtitle">{tn(count, "{n} file will be made", "{n} files will be made")}</h2>
            <p className="k-caption muted">
              <bdi>{info?.familyName}</bdi> <bdi>{styles.join(", ")}</bdi>
              {everyFont && ` · ${tn(x.others + 1, "{n} font, with all its styles", "{n} fonts, with all their styles")}`}
            </p>
          </header>

          {busy && <output className="notice export-busy k-label">{t("Compiling fonts… this can take a little while for large fonts.")}<progress className="busy-bar" aria-label={t("Exporting…")} /></output>}
          {x.error && <p className="notice notice-danger k-label" role="alert">{x.error}</p>}
          {x.installNote && <output className="notice k-label">{x.installNote}</output>}
          {written > 0 && (
            <output className="exs-card exs-done">
              <strong>✓ {tn(written, "Exported {n} file", "Exported {n} files")}</strong>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" disabled={!isTauri} onClick={() => { revealItemInDir(report?.files[0]?.path ?? ufo?.files[0] ?? x.dir).catch((e) => x.setError(errorMessage(e))); }}><FolderIcon size={14} /> {t("Show in Explorer")}</button>
              {!!report?.files.length && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setChecking(true)}>{t("Check font")}</button>}
            </output>
          )}
          {[...(report?.problems ?? []), ...(ufo?.problems ?? [])].map((p) => <p key={p} className="notice notice-warning k-label">⚠ {translateMessage(p)}</p>)}
          {(report?.warnings ?? []).map((p) => <p key={p} className="notice notice-warning k-label">{translateMessage(p)}</p>)}

          <table className="exs-card exs-files">
            <thead><tr><th><span className="exs-file">{t("File")}</span></th><th>{t("For")}</th><th>{t("About|size")}</th></tr></thead>
            <tbody>
              {plan.map((f) => (
                <tr key={f.file}>
                  <td><label className="check-row"><input type="checkbox" checked={everyFont || !skipped.has(f.file)} disabled={busy || everyFont}
                    onChange={() => setSkipped((s) => { const next = new Set(s); if (!next.delete(f.file)) next.add(f.file); return next; })} /><bdi className="exs-file">{f.file}</bdi></label></td>
                  <td>{f.format === "afm" ? t("Print") : purpose(f.format)}</td>
                  <td className="muted">{sizes.has(f.file) ? <bdi>{kb(sizes.get(f.file)!)}</bdi> : "—"}</td>
                </tr>
              ))}
              {source && <tr><td><label className="check-row"><input type="checkbox" checked disabled={busy} onChange={() => { keep(SOURCE_KEY, false); setSource(false); }} /><bdi className="exs-file">{DESIGNSPACE}</bdi></label></td><td>{t("Font apps")}</td><td className="muted">—</td></tr>}
              {count === 0 && plan.length === 0 && <tr><td colSpan={3} className="muted">{t("Nothing to create yet.")}</td></tr>}
            </tbody>
          </table>

          <QuickCheckCard version={version} visible={visible} leaveEmpty={leaveEmpty} disabled={busy} everyFont={everyFont} onLeaveEmpty={setLeaveEmpty} onGlyph={onGlyph} onUpdateSpacing={onUpdateSpacing} onAddDesigner={onAddDesigner} onFullCheck={() => setFullCheck(true)} />

          <section className="exs-card" aria-labelledby="exs-will">
            <h3 id="exs-will" className="k-body-strong">{t("Kernest will")}</h3>
            <div className="exs-will">
              {will("removeOverlaps", t("Join overlapping shapes"), t("in static fonts (variable fonts keep them)"))}
              {will("applyMetricsKeys", t("Update linked spacing"), t("such as =n on sidebearings"))}
              {info?.hinting?.sharpness
                ? <div title={info.hinting.sharpness === "byHand" ? t("By hand: only the hints set on letters") : undefined}><Switch label={t("Sharpen small sizes")}
                    checked={info.hinting.sharpness !== "off"} disabled={busy || (!formats.ttf && !formats.woff2 && !formats.woff)} onChange={x.setSharpness} /></div>
                : will("autohint", t("Sharpen small sizes"), undefined, !formats.ttf && !formats.woff2 && !formats.woff)}
              {will("productionNames", t("Use standard glyph names"), info?.disablesNiceNames ? t("off: Use friendly glyph names is off in Font settings › Font tech") : undefined, !!info?.disablesNiceNames, formats.productionNames && !info?.disablesNiceNames)}
            </div>
          </section>

          <section className="exs-card" aria-labelledby="exs-save">
            <h3 id="exs-save" className="k-body-strong">{t("Save to")}</h3>
            <div className="row export-folder">
              <input className="text-input dest-input" aria-labelledby="exs-save" value={x.dir} onChange={(e) => { x.setDir(e.target.value); x.setDirEdited(true); }} disabled={busy} spellCheck={false} />
              <button type="button" className="btn btn-secondary" onClick={x.browse} disabled={busy || !isTauri}>{t("Change…")}</button>
            </div>
            {x.others > 0 && <Switch label={t("Also export all open fonts")} checked={everyFont} disabled={busy} onChange={x.setEveryFont} />}
          </section>
        </div>

        <aside className="exs-side" aria-label={t("After export")}>
          <section>
            <h3 className="k-body-strong">{t("Preview")}</h3>
            <div className="exs-sample" style={{ fontFamily: family ? `"${family}"` : undefined, opacity: family ? 1 : 0 }}>
              {sample.map((line) => <div key={line} dir="auto">{line}</div>)}
            </div>
            {faceError && <p className="k-caption muted">{translateMessage(faceError)}</p>}
          </section>
          <section>
            <h3 className="k-body-strong">{t("After export")}</h3>
            <Switch label={t("Install it for me")} checked={after.install && desktop} disabled={busy || !desktop} onChange={(install) => change({ install })} />
            <Switch label={t("Open in the browser")} checked={after.browser && web} disabled={busy || !web} onChange={(browser) => change({ browser })} />
            <Switch label={t("Show the folder")} checked={after.folder} disabled={busy} onChange={(folder) => change({ folder })} />
          </section>
          <details className="exs-more">
            <summary><span className="k-body-strong">{t("More options")}</span><span className="k-caption muted">{t("AFM, folders")}</span></summary>
            <div>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !info || !isTauri} title={t("Opens the fonts as web fonts in your browser")} onClick={() => x.trial("web", true)}>{t("Preview in browser")}</button>
              <Switch label={t("Static fonts")} checked={x.statics} disabled={busy} onChange={x.setStatics} />
              {x.statics && !!info?.instances.length && (
                <fieldset className="field export-instance-picks" disabled={busy}>
                  <legend className="k-label">{t("Instances")}</legend>
                  <label className="check-row"><input type="checkbox" checked={allInstances} onChange={(e) => { x.setAllInstances(e.target.checked); if (!e.target.checked && !selectedInstances.length) x.setSelectedInstances(x.exportedInstances.map((i) => i.name)); }} />{t("All exported instances")}</label>
                  {!allInstances && info.instances.map((i) => (
                    <label key={i.name} className="check-row"><input type="checkbox" checked={selectedInstances.includes(i.name)} aria-label={t("Export instance {name}", { name: i.name })}
                      onChange={() => x.setSelectedInstances((names) => (names.includes(i.name) ? names.filter((n) => n !== i.name) : [...names, i.name]))} />{i.name}</label>
                  ))}
                </fieldset>
              )}
              {option("woff", WOFF_LABEL, t("web fonts for older browsers (WOFF 1.0)"))}
              {option("afm", t("Write AFM"), t("an Adobe Font Metrics file next to each static font"), !x.statics)}
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onExportUfo}>{t("UFO options…")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !isTauri} onClick={onSaveGlyphs}>{t("Save a .glyphs copy…")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !info || !isTauri} title={t("Installs static TTFs for your Windows account")} onClick={() => x.trial("user", true)}>{t("Install for me")}</button>
              <ol className="k-caption muted">
                <li>{t("Test in other apps loads the fonts for this session only, so apps never keep an old copy.")}</li>
                <li>{t("Install for me puts them in your own fonts folder; restart the app you test in.")}</li>
                <li>{t("Browsers: press Ctrl+F5 to reload without the cache.")}</li>
              </ol>
            </div>
          </details>
          {x.destinations.length > 0 && (
            <details className="exs-more">
              <summary><span className="k-body-strong">{t("Send to Adobe apps")}</span><span className="k-caption muted">{t("needs admin rights")}</span></summary>
              <div className="dest-list">
                {x.destinations.map((d) => (
                  <button key={d.id} type="button" className={`dest-item${x.dir.trim() === d.path ? " is-selected" : ""}`} disabled={busy} aria-pressed={x.dir.trim() === d.path}
                    onClick={() => { x.setDir(d.path); x.setDirEdited(true); }}>
                    <span className="k-code"><bdi>{d.path}</bdi></span>
                    <small className="k-caption muted">{d.id === "user-fonts" ? t("Your fonts folder (Install for me also registers them with Windows)") : d.id === "adobe" ? t("Adobe apps (needs admin rights)") : t("Web preview folder")}{d.exists ? "" : ` · ${t("created on export")}`}</small>
                  </button>
                ))}
              </div>
              <p className="k-caption muted">{t("Adobe apps also read fonts from the Adobe Fonts folder (needs admin rights).")}</p>
            </details>
          )}
        </aside>
      </div>

      <footer className="exs-footer">
        <span className="k-caption muted">{t("Your font file is not changed.")}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" disabled={busy || !info || !isTauri} title={t("Builds static TTFs and loads them until Kernest quits")} onClick={() => x.trial("test", true)}>{t("Test first")}</button>
        <button type="button" className={`btn btn-primary${busy ? " is-busy" : ""}`} disabled={busy || !info || count === 0} onClick={() => { exportAll(); }}>
          {busy ? t("Exporting…") : tn(count, "Export {n} file", "Export {n} files")}
        </button>
      </footer>
    </div>
  );
}
