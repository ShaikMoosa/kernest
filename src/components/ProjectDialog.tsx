import { useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { errorMessage, isTauri, type Instance } from "../lib/backend";
import { project, type ProjectFormats, type ProjectView } from "../lib/project";
import { duplicateInstance, exportFolderOf, moveItem, newInstance, withExportFolder } from "../lib/projectList";
import { VariableFontList } from "./VariableFontList";
import { CloseIcon, FolderIcon } from "./Icons";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  view: ProjectView;
  onChange: (view: ProjectView) => void;
  onClose: () => void;
}

const FORMATS_KEY = "kernest.projectFormats";

export function savedFormats(): ProjectFormats {
  try {
    const f = JSON.parse(localStorage.getItem(FORMATS_KEY) ?? "null");
    if (f && typeof f === "object") return { ttf: !!f.ttf, otf: !!f.otf, woff2: !!f.woff2, variable: !!f.variable };
  } catch {
    // A bad saved value falls back to OTF.
  }
  return { ttf: false, otf: true, woff2: false, variable: false };
}

/** A typed weight or width class: empty is automatic; anything not a number is ignored. */
const classValue = (text: string): number | undefined | null => {
  if (text.trim() === "") return undefined;
  const v = Number(text);
  return Number.isFinite(v) ? Math.round(v) : null;
};
const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const parentFolder = (path: string) => path.replace(/[\\/][^\\/]*$/, "");

/**
 * SMO-67 · A Glyphs project: instances and an export folder kept apart from the font
 * they export (File › New Project / Open Project). The font is read, never changed.
 */
export function ProjectDialog({ view, onChange, onClose }: Props) {
  const [tab, setTab] = useState<"instances" | "settings">("instances");
  const [selected, setSelected] = useState(0);
  const [draft, setDraft] = useState<Instance[]>(view.instances);
  const [formats, setFormats] = useState<ProjectFormats>(savedFormats);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);

  useEffect(() => {
    setDraft(view.instances);
    // A shorter list (the font's instances, another font) keeps a valid selection.
    setSelected((i) => Math.max(0, Math.min(i, view.instances.length - 1)));
  }, [view.instances]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const run = async (work: () => Promise<ProjectView | void>) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const next = await work();
      if (next) onChange(next);
    } catch (e) {
      setError(translateMessage(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  /** Sends the edited list; on an error the list goes back to what the app has. */
  const commit = (list: Instance[], select = selected) => {
    setDraft(list);
    setSelected(Math.max(0, Math.min(select, list.length - 1)));
    if (JSON.stringify(list) === JSON.stringify(view.instances)) return;
    void run(async () => {
      try {
        return await project.setInstances(list);
      } catch (e) {
        setDraft(view.instances);
        throw e;
      }
    });
  };

  const edit = (patch: Partial<Instance>, send: boolean) => {
    const list = draft.map((x, i) => (i === selected ? { ...x, ...patch } : x));
    if (send) commit(list);
    else setDraft(list);
  };

  const chooseSource = () => run(async () => {
    const picked = await open({
      multiple: false,
      title: t("Choose the project's font"),
      defaultPath: parentFolder(view.source) || undefined,
      filters: [{ name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] }],
    });
    if (typeof picked === "string") return project.setSource(picked);
  });

  const chooseFolder = () => run(async () => {
    const picked = await open({ directory: true, multiple: false, title: t("Export destination"), defaultPath: view.exportFolder || undefined });
    if (typeof picked === "string") return project.setExportFolder(picked);
  });

  const saveAs = () => run(async () => {
    const stem = view.path ? fileName(view.path) : `${view.familyName}.glyphsproject`;
    const picked = await save({ title: t("Save project as"), defaultPath: stem, filters: [{ name: t("Glyphs project"), extensions: ["glyphsproject"] }] });
    if (picked) return project.save(picked);
  });

  const saveProject = () => (view.path ? run(() => project.save()) : saveAs());

  const exportFonts = () => run(async () => {
    localStorage.setItem(FORMATS_KEY, JSON.stringify(formats));
    const report = await project.export(formats);
    if (report.problems.length) setError(report.problems.map(translateMessage).join("\n"));
    setResult(tn(report.files.length, "Exported 1 font to {folder}.", "Exported {n} fonts to {folder}.", { folder: view.exportFolder ?? "" }));
  });

  const current = draft[selected];
  const title = view.path ? fileName(view.path) : t("Untitled project");
  const anyFormat = formats.ttf || formats.otf || formats.woff2 || formats.variable;

  return (
    <div className="scrim" role="presentation">
      <div className="dialog project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-title">
        <header className="dialog-header">
          <h2 id="project-title" className="k-subtitle">{t("Project")} · {title}{view.dirty ? " •" : ""}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose} disabled={busy}><CloseIcon /></button>
        </header>
        <div className="segmented project-tabs" role="group" aria-label={t("Project")}>
          <button type="button" aria-pressed={tab === "instances"} className={`segment${tab === "instances" ? " is-selected" : ""}`} onClick={() => setTab("instances")}>{t("Instances")}</button>
          <button type="button" aria-pressed={tab === "settings"} className={`segment${tab === "settings" ? " is-selected" : ""}`} onClick={() => setTab("settings")}>{t("Settings")}</button>
        </div>
        <div className="dialog-body">
          <p className="k-caption muted">{t("Exports instances of {family} without changing its font file.", { family: view.familyName })}</p>
          {view.notes.map((n) => <p key={n} className="notice notice-warning k-label">⚠ {translateMessage(n)}</p>)}
          {tab === "settings" ? (
            <div className="project-settings">
              <label className="field">
                <span className="k-label">{t("Font")}</span>
                <span className="row">
                  <input className="text-input dest-input" value={view.source} readOnly aria-label={t("Font")} spellCheck={false} />
                  <button type="button" className="btn btn-secondary" onClick={chooseSource} disabled={busy || !isTauri}>{t("Choose…")}</button>
                </span>
              </label>
              <label className="field">
                <span className="k-label">{t("Export destination")}</span>
                <span className="row">
                  <input className="text-input dest-input" value={view.exportFolder ?? ""} readOnly placeholder={t("Not chosen yet")} aria-label={t("Export destination")} spellCheck={false} />
                  <button type="button" className="btn btn-secondary" onClick={chooseFolder} disabled={busy || !isTauri}><FolderIcon size={14} /> {t("Browse…")}</button>
                </span>
              </label>
              <fieldset className="field">
                <legend className="k-label">{t("Formats")}</legend>
                {([["otf", t("OTF (PostScript outlines)")], ["ttf", t("TTF (TrueType outlines)")], ["woff2", t("WOFF2 web fonts")], ["variable", t("Variable font")]] as const).map(([key, label]) => (
                  <label key={key} className="check-row"><input type="checkbox" checked={formats[key]} disabled={busy || (key === "variable" && view.axes.length === 0)} onChange={(e) => setFormats({ ...formats, [key]: e.target.checked })} /> <span className="k-body">{label}</span></label>
                ))}
              </fieldset>
              {view.axes.length > 0 && <VariableFontList fonts={view.variableFonts} axes={view.axes} family={view.familyName} busy={busy}
                onChange={(fonts) => run(() => project.setVariableFonts(fonts))} />}
            </div>
          ) : (
            <div className="project-instances">
              <div className="project-list">
                <ul aria-label={t("Instances")}>
                  {draft.map((inst, i) => (
                    <li key={`${inst.familyName ?? ""}-${inst.name}-${i}`}>
                      <button type="button" className={`project-item${i === selected ? " is-selected" : ""}${inst.export === false ? " muted" : ""}`} aria-pressed={i === selected} onClick={() => setSelected(i)} draggable={!busy}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", inst.name); e.dataTransfer.effectAllowed = "move"; setDragged(i); }}
                      onDragEnd={() => setDragged(null)}
                      onDragOver={(e) => { if (dragged !== null) e.preventDefault(); }}
                      onDrop={(e) => { e.preventDefault(); if (dragged !== null && dragged !== i) commit(moveItem(draft, dragged, i - dragged), i); setDragged(null); }}>
                        <span className="k-body">{inst.name}</span>
                        {inst.familyName && <span className="k-caption muted">{inst.familyName}</span>}
                      </button>
                    </li>
                  ))}
                  {draft.length === 0 && <li className="k-caption muted">{t("No instances. Add one, or take the font's own.")}</li>}
                </ul>
                <div className="row project-list-tools">
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Add instance")} title={t("Add instance")} disabled={busy} onClick={() => commit([...draft, newInstance(draft, view.axes)], draft.length)}>+</button>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Remove instance")} title={t("Remove instance")} disabled={busy || !current} onClick={() => commit(draft.filter((_, i) => i !== selected))}>−</button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !current} onClick={() => current && commit([...draft.slice(0, selected + 1), duplicateInstance(draft, current), ...draft.slice(selected + 1)], selected + 1)}>{t("Duplicate")}</button>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Move up")} title={t("Move up")} disabled={busy || selected === 0} onClick={() => commit(moveItem(draft, selected, -1), selected - 1)}>↑</button>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Move down")} title={t("Move down")} disabled={busy || selected >= draft.length - 1} onClick={() => commit(moveItem(draft, selected, 1), selected + 1)}>↓</button>
                  <button type="button" className="btn btn-secondary btn-sm" title={t("Replace the list with the font's own instances")} disabled={busy} onClick={() => run(() => project.revert())}>{t("Use the font's instances")}</button>
                </div>
              </div>
              {current ? (
                <div className="project-editor">
                  <label className="field"><span className="k-caption muted">{t("Name")}</span><input className="text-input" value={current.name} disabled={busy} onChange={(e) => edit({ name: e.target.value }, false)} onBlur={() => commit(draft)} /></label>
                  <label className="field"><span className="k-caption muted">{t("Family name")}</span><input className="text-input" value={current.familyName ?? ""} placeholder={view.familyName} disabled={busy} onChange={(e) => edit({ familyName: e.target.value || undefined }, false)} onBlur={() => commit(draft)} /></label>
                  <label className="check-row"><input type="checkbox" checked={current.export !== false} disabled={busy} onChange={(e) => edit({ export: e.target.checked }, true)} /> <span className="k-body">{t("Export this instance")}</span></label>
                  {view.axes.map((a) => (
                    <label key={a.tag} className="field">
                      <span className="k-caption muted">{a.name} ({a.min}–{a.max})</span>
                      <input className="text-input" type="number" step="any" value={current.location[a.tag] ?? a.default} disabled={busy}
                        onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v)) edit({ location: { ...current.location, [a.tag]: v } }, false); }}
                        onBlur={() => commit(draft)} />
                    </label>
                  ))}
                  <label className="field"><span className="k-caption muted">{t("Weight class")}</span><input className="text-input" type="number" min={1} max={1000} value={current.weightClass ?? ""} placeholder={t("Automatic")} disabled={busy}
                    onChange={(e) => { const v = classValue(e.target.value); if (v !== null) edit({ weightClass: v }, false); }} onBlur={() => commit(draft)} /></label>
                  <label className="field"><span className="k-caption muted">{t("Width class")}</span><input className="text-input" type="number" min={1} max={9} value={current.widthClass ?? ""} placeholder={t("Automatic")} disabled={busy}
                    onChange={(e) => { const v = classValue(e.target.value); if (v !== null) edit({ widthClass: v }, false); }} onBlur={() => commit(draft)} /></label>
                  <label className="field"><span className="k-caption muted">{t("Export Folder")}</span><input className="text-input" value={exportFolderOf(current.customParameters)} placeholder={t("A folder inside the export destination")} disabled={busy}
                    onChange={(e) => edit({ customParameters: withExportFolder(current.customParameters, e.target.value) }, false)} onBlur={() => commit(draft)} /></label>
                  <p className="k-caption muted">{t("Other instance settings (naming, custom parameters, glyph changes) are kept as they are; edit them in the font's Font settings › Exports and use the font's instances again.")}</p>
                </div>
              ) : <div className="project-editor" />}
            </div>
          )}
          {error && <p className="notice notice-warning k-label" role="alert">{error}</p>}
          {result && <p className="notice notice-success k-label" role="status">{result}</p>}
        </div>
        <footer className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={saveAs} disabled={busy || !isTauri}>{t("Save As…")}</button>
          <button type="button" className="btn btn-secondary" onClick={saveProject} disabled={busy || !isTauri || (!view.dirty && !!view.path)}>{t("Save")}</button>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={exportFonts} disabled={busy || !anyFormat || !view.exportFolder || !view.path || view.dirty}
            title={view.dirty || !view.path ? t("Save the project before exporting it.") : !view.exportFolder ? t("Choose an export destination first.") : undefined}>{t("Export")}</button>
        </footer>
      </div>
    </div>
  );
}
