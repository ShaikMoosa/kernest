import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { errorMessage, isTauri, type DocStatus, type ExportDestination } from "../lib/backend";
import { fileName, kb, useExport, WOFF_LABEL } from "../lib/useExport";
import { CloseIcon, FolderIcon } from "./Icons";
import { QualityDialog } from "./QualityDialog";
import { t, tn, translateMessage } from "../lib/i18n";

/** S14 · Export: variable and static fonts as TTF, OTF and WOFF2. */
export function ExportDialog({ fontPath, version, onChanged, onClose, onExported, onFontInfo, onGlyph }: { fontPath: string | null; version: number; onChanged: (status: DocStatus) => void; onClose: () => void; onExported?: () => void; onFontInfo: () => void; onGlyph: (name: string) => void }) {
  const {
    info, others, everyFont, setEveryFont, setVariable, statics, setStatics, formats, setFormat, setFormats,
    dir, setDir, setDirEdited, browse, busy, report, error, setError, installNote, destinations,
    selectedPreset, presetName, setPresetName, choosePreset, savePreset,
    allInstances, setAllInstances, selectedInstances, setSelectedInstances,
    canVariable, wantVariable, variableNote, exportedInstances, staticStyles, nothing, fileCount, run, trial,
  } = useExport({ fontPath, version, onChanged, onExported });
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && !checking && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy, checking]);

  const destLabel = (d: ExportDestination) => d.id === "user-fonts" ? t("Your fonts folder (Install for me also registers them with Windows)") : d.id === "adobe" ? t("Adobe apps (needs admin rights)") : t("Web preview folder");

  // Desktop and Web are the two questions; the formats behind them are under Options.
  const desktop = formats.ttf || formats.otf;
  const web = formats.woff2 || formats.woff === true;
  const toggleDesktop = (on: boolean) => setFormats((f) => ({ ...f, ttf: on, otf: on ? f.otf : false }));
  const toggleWeb = (on: boolean) => setFormats((f) => ({ ...f, woff2: on, woff: on ? f.woff : false }));

  if (checking && report && info) return <QualityDialog files={report.files} familyName={info.familyName} glyphNames={info.glyphOrder} onClose={() => setChecking(false)} onFontInfo={onFontInfo} onGlyph={onGlyph} />;

  return (
    <div className="scrim" role="presentation">
      <div className="dialog export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="dialog-header">
          <h2 id="export-title" className="k-subtitle">{t("Export {name}", { name: info?.familyName ?? "" })}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose} disabled={busy}><CloseIcon /></button>
        </header>
        <div className="dialog-body export-body">
          <fieldset className="export-uses" disabled={busy}>
            <legend className="k-body-strong">{t("Where will you use it?")}</legend>
            <label className={`export-use${desktop ? " is-selected" : ""}`}>
              <span className="check-row"><input type="checkbox" checked={desktop} onChange={(e) => toggleDesktop(e.target.checked)} /><strong>{t("Desktop")}</strong></span>
              <span className="k-caption muted">{t("TTF, for Windows, Figma, Office")}</span>
            </label>
            <label className={`export-use${web ? " is-selected" : ""}`}>
              <span className="check-row"><input type="checkbox" checked={web} onChange={(e) => toggleWeb(e.target.checked)} /><strong>{t("Web")}</strong></span>
              <span className="k-caption muted">{t("WOFF2, for websites")}</span>
            </label>
          </fieldset>
          <label className="field">
            <span className="k-caption muted">{t("Save to")}</span>
            <span className="row">
              <input className="text-input dest-input" value={dir} onChange={(e) => { setDir(e.target.value); setDirEdited(true); }} disabled={busy} spellCheck={false} />
              <button type="button" className="btn btn-secondary" onClick={browse} disabled={busy || !isTauri}>{t("Change…")}</button>
            </span>
          </label>
          {others > 0 && (
            <label className="check-row export-option" aria-label={t("All open fonts")}>
              <input type="checkbox" checked={everyFont} disabled={busy} onChange={(e) => setEveryFont(e.target.checked)} />
              <span className="export-text">
                <span className="k-body-strong">{t("All open fonts")}</span>
                <span className="k-caption muted">{tn(others + 1, "{n} font, with all its styles", "{n} fonts, with all their styles")}</span>
              </span>
            </label>
          )}
          <details className="export-options">
            <summary className="k-body">{t("Options")} <span className="muted">{t("(formats, variable font, hinting, presets)")}</span></summary>
          <fieldset className="field" disabled={busy}>
            <legend className="k-overline muted">{t("Fonts")}</legend>
            <label className="check-row export-option">
              <input type="checkbox" checked={wantVariable} disabled={!canVariable} onChange={(e) => setVariable(e.target.checked)} />
              <span className="export-text">
                <span className="k-body-strong">{t("Variable font")}</span>
                <span className="k-caption muted">{variableNote}</span>
              </span>
            </label>
            <label className="check-row export-option">
              <input type="checkbox" checked={statics} onChange={(e) => setStatics(e.target.checked)} />
              <span className="export-text">
                <span className="k-body-strong">{t("Static fonts")}</span>
                <span className="k-caption muted">
                  {tn(staticStyles.length, "{n} file: {styles}", "{n} files: {styles}", { styles: staticStyles.join(", ") })}
                  {exportedInstances.length ? ` ${t("(instances)")}` : ` ${t("(one per master)")}`}
                </span>
              </span>
            </label>
          </fieldset>
          {statics && !!info?.instances.length && <fieldset className="field export-instance-picks" disabled={busy}><legend className="k-label">{t("Instances")}</legend><label className="check-row"><input type="checkbox" checked={allInstances} onChange={e => { setAllInstances(e.target.checked); if (!e.target.checked && !selectedInstances.length) setSelectedInstances(exportedInstances.map(i => i.name)); }} />{t("All exported instances")}</label>{!allInstances && info.instances.map(i => <label key={i.name} className="check-row"><input type="checkbox" checked={selectedInstances.includes(i.name)} aria-label={t("Export instance {name}", { name: i.name })} onChange={() => setSelectedInstances(names => names.includes(i.name) ? names.filter(n => n !== i.name) : [...names, i.name])} />{i.name}</label>)}</fieldset>}
          <fieldset className="field" disabled={busy}>
            <legend className="k-overline muted">{t("Formats")}</legend>
            <div className="export-formats">
              <label className="check-row"><input type="checkbox" checked={formats.ttf} onChange={(e) => setFormat("ttf", e.target.checked)} /> <span className="k-body">TTF</span> <span className="k-caption muted">{t("TrueType, for desktop apps")}</span></label>
              <label className="check-row"><input type="checkbox" checked={formats.otf} onChange={(e) => setFormat("otf", e.target.checked)} /> <span className="k-body">OTF</span> <span className="k-caption muted">{t("PostScript outlines (CFF, and CFF2 for variable)")}</span></label>
              <label className="check-row"><input type="checkbox" checked={formats.woff2} onChange={(e) => setFormat("woff2", e.target.checked)} /> <span className="k-body">WOFF2</span> <span className="k-caption muted">{t("compressed web fonts")}</span></label>
              <label className="check-row"><input type="checkbox" checked={formats.woff === true} onChange={(e) => setFormat("woff", e.target.checked)} /> <span className="k-body">{WOFF_LABEL}</span> <span className="k-caption muted">{t("web fonts for older browsers (WOFF 1.0)")}</span></label>
            </div>
          </fieldset>
          <fieldset className="field" disabled={busy}>
            <legend className="k-overline muted">{t("Before building")}</legend>
            <label className="check-row"><input type="checkbox" checked={formats.removeOverlaps} onChange={(e) => setFormat("removeOverlaps", e.target.checked)} /> <span className="k-body">{t("Remove overlaps")}</span> <span className="k-caption muted">{t("in static fonts (variable fonts keep them)")}</span></label>
            <label className="check-row"><input type="checkbox" checked={formats.applyMetricsKeys} onChange={(e) => setFormat("applyMetricsKeys", e.target.checked)} /> <span className="k-body">{t("Apply metrics keys")}</span> <span className="k-caption muted">{t("such as =n on sidebearings")}</span></label>
            <label className="check-row"><input type="checkbox" checked={formats.autohint} disabled={!formats.ttf && !formats.woff2 && !formats.woff} onChange={(e) => setFormat("autohint", e.target.checked)} /> <span className="k-body">{t("Autohint")}</span> <span className="k-caption muted">{t("sharper TTF and WOFF2 text on Windows; leaves manual TrueType hints out")}</span></label>
            <label className="check-row"><input type="checkbox" checked={formats.productionNames && !info?.disablesNiceNames} disabled={!!info?.disablesNiceNames} onChange={(e) => setFormat("productionNames", e.target.checked)} /> <span className="k-body">{t("Use production names")}</span> <span className="k-caption muted">{info?.disablesNiceNames ? t("off: Disable nice names is on in Font settings › Other") : t("the glyph names written into the font file")}</span></label>
            <label className="check-row"><input type="checkbox" checked={formats.afm} disabled={!statics} onChange={(e) => setFormat("afm", e.target.checked)} /> <span className="k-body">{t("Write AFM")}</span> <span className="k-caption muted">{t("an Adobe Font Metrics file next to each static font")}</span></label>
          </fieldset>
          {destinations.length > 0 && (
            <div className="field">
              <span className="k-overline muted">{t("Quick destinations")}</span>
              <div className="dest-list">
                {destinations.map((d) => (
                  <button key={d.id} type="button" className={`dest-item${dir.trim() === d.path ? " is-selected" : ""}`} disabled={busy}
                    onClick={() => { setDir(d.path); setDirEdited(true); }}>
                    <span className="k-code">{d.path}</span>
                    <small className="k-caption muted">{destLabel(d)}{d.exists ? "" : ` · ${t("created on export")}`}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="export-presets">
          <h3 className="k-subtitle">{t("Presets")}</h3>
          <label className="field"><span className="k-caption muted">{t("Saved preset")}</span><select value={selectedPreset} disabled={busy} aria-label={t("Saved preset")} onChange={e => choosePreset(e.target.value)}><option value="">{t("Custom settings")}</option>{info?.exportPresets.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}</select></label>
          <div className="preset-list">{info?.exportPresets.map(p => <button key={p.name} type="button" disabled={busy} className={selectedPreset === p.name ? "is-selected" : ""} onClick={() => choosePreset(p.name)}><strong>{p.name}</strong><small>{p.formats.map(f => f.toUpperCase()).join(" + ")}{p.options.variable ? ` · ${t("Variable font")}` : ""}</small></button>)}</div>
          <label className="field"><span className="k-caption muted">{t("Preset name")}</span><input value={presetName} maxLength={64} disabled={busy} aria-label={t("Preset name")} onChange={e => setPresetName(e.target.value)} /></label>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !info || nothing} onClick={() => savePreset()}>{t("Save preset")}</button>
          <button type="button" className="btn btn-danger btn-sm" disabled={busy || !selectedPreset} onClick={() => savePreset(true)}>{t("Remove preset")}</button>
          <p className="k-caption muted">{t("Presets are saved in this font and shared with the command line. Save preset keeps your current choices.")}</p>
          </div>
          <details className="field cache-tips">
            <summary className="k-caption">{t("Trying fonts in other apps")}</summary>
            <ol className="k-caption">
              <li>{t("Test in other apps loads the fonts for this session only, so apps never keep an old copy.")}</li>
              <li>{t("Install for me puts them in your own fonts folder; restart the app you test in.")}</li>
              <li>{t("Adobe apps also read fonts from the Adobe Fonts folder (needs admin rights).")}</li>
              <li>{t("Browsers: press Ctrl+F5 to reload without the cache.")}</li>
            </ol>
          </details>
          </details>
          <section className="export-try">
            <h3 className="k-body-strong">{t("Try it first")}</h3>
            <div className="export-try-buttons">
              <button type="button" className="btn btn-secondary" disabled={busy || !info || !isTauri} title={t("Builds static TTFs and loads them until Kernest quits")} onClick={() => trial("test")}>{t("Test in other apps")}</button>
              <button type="button" className="btn btn-secondary" disabled={busy || !info || !isTauri} title={t("Opens the fonts as web fonts in your browser")} onClick={() => trial("web")}>{t("Preview in browser")}</button>
              <button type="button" className="btn btn-secondary" disabled={busy || !info || !isTauri} title={t("Installs static TTFs for your Windows account")} onClick={() => trial("user")}>{t("Install for me")}</button>
            </div>
          </section>
          {installNote && <p className="notice k-label" role="status">{installNote}</p>}
          {busy && <output className="notice export-busy k-label">{t("Compiling fonts… this can take a little while for large fonts.")}<progress className="busy-bar" aria-label={t("Exporting…")} /></output>}
          {error && <p className="notice notice-danger k-label">{error}</p>}
          {report && (
            <div className="export-report" role="status">
              {report.files.length > 0 && (
                <>
                  <p className="k-body-strong">✓ {tn(report.files.length, "Exported {n} font", "Exported {n} fonts")}</p>
                  <div className="row">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={!isTauri} onClick={() => { revealItemInDir(report.files[0].path).catch((e) => setError(errorMessage(e))); }}><FolderIcon size={14} /> {t("Show in Explorer")}</button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setChecking(true)}>{t("Check font")}</button>
                  </div>
                  <ul className="export-files">
                    {report.files.map((f) => (
                      <li key={f.path} title={f.path}>
                        <span className={`pill ${f.kind === "variable" ? "pill-group" : "pill-static"}`}>{t(f.kind)}</span>
                        <span className="pill">{f.format.toUpperCase()}</span>
                        <span className="k-code">{fileName(f.path)}</span>
                        <span className="spacer" />
                        <span className="k-caption muted">{kb(f.bytes)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {report.problems.map((p) => <p key={p} className="notice notice-warning k-label">⚠ {translateMessage(p)}</p>)}
              {(report.warnings ?? []).map((p) => <p key={p} className="notice notice-warning k-label">{translateMessage(p)}</p>)}
            </div>
          )}
        </div>
        <footer className="dialog-footer">
          <span className="k-caption muted">{nothing ? t("Nothing to create yet.") : everyFont ? tn(others + 1, "{n} font, with all its styles", "{n} fonts, with all their styles") : tn(fileCount, "{n} font will be created", "{n} fonts will be created")}</span>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>{report ? t("Done") : t("Cancel")}</button>
          <button type="button" className={`btn btn-primary${busy ? " is-busy" : ""}`} onClick={() => run()} disabled={busy || nothing || !info}>{busy ? t("Exporting…") : t("Export")}</button>
        </footer>
      </div>
    </div>
  );
}
