import { ContextMenu } from "./ContextMenu";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { backend, errorMessage, type Backup, type FontView, type SaveFormat, type UserSettings } from "../lib/backend";
import { baseName, pickImportFolder, relativeDate } from "../lib/desktop";
import { forgetProject, loadProjects } from "../lib/recentProjects";
import { t, tn, translateMessage } from "../lib/i18n";
import { CloseIcon } from "./Icons";

interface Props {
  visible: boolean;
  font: FontView;
  dirty: boolean;
  user: UserSettings;
  onUser: (next: UserSettings) => Promise<void>;
  /** Saves as that file and keeps working in it. */
  onSaveAs: () => void;
  onSaved: (path: string) => void;
  /** Asks before something is written over or taken back. */
  confirm: (title: string, message: string, okLabel: string) => Promise<boolean>;
  onLook: (path: string) => void;
  onRestored: (path: string) => Promise<void>;
  onOpenFolder: (which: "backups" | "logs") => void;
  onNewProject: () => void;
  onOpenProject: (path?: string) => void;
  onExportProject: (path: string) => void;
  onCompare: () => void;
}

const savedName = (font: FontView) => (font.path ? baseName(font.path.replace(/[\\/]+$/, "")).replace(/\.(kernest|glyphs|glyphspackage|ufo)$/i, "") : font.familyName);
const parentOf = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");

function changeLabel(b: Backup): string {
  if (b.change === "first") return tn(b.glyphs, "{n} glyph", "{n} glyphs");
  if (b.change === "glyphs") return tn(b.glyphs, "{n} glyph changed", "{n} glyphs changed");
  return { spacing: t("Spacing"), colour: t("Colour"), features: t("Features"), other: t("Other changes") }[b.change];
}

/** The Files page: copies, backups and projects in one place (SMO-542). */
export function FilesPage({ visible, font, dirty, user, onUser, onSaveAs, onSaved, confirm, onLook, onRestored, onOpenFolder, onNewProject, onOpenProject, onExportProject, onCompare }: Props) {
  const [format, setFormat] = useState<SaveFormat>("kernest");
  const [version, setVersion] = useState(3);
  const [name, setName] = useState(() => `${savedName(font)} ${t("copy")}`);
  const [folder, setFolder] = useState(() => (font.path ? parentOf(font.path) : ""));
  const [saveMenu, setSaveMenu] = useState<{ x: number; y: number } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [backups, setBackups] = useState<Backup[] | null>(null);
  const [projects, setProjects] = useState(loadProjects);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState("copy");
  const page = useRef<HTMLDivElement>(null);
  const fail = (e: unknown) => setError(translateMessage(errorMessage(e)));
  // A font saved for the first time, or saved as, offers its folder.
  useEffect(() => {
    if (font.path) setFolder(parentOf(font.path));
  }, [font.path]);

  const reload = useCallback(() => {
    backend.listBackups().then(setBackups, (e) => { setBackups([]); setError(translateMessage(errorMessage(e))); });
    setProjects(loadProjects());
  }, []);
  useEffect(() => { if (visible) reload(); }, [visible, reload]);
  useEffect(() => { backend.fontInfo().then((i) => setVersion(i.glyphsVersion), () => {}); }, []);

  const glyphs = format === "glyphs" || format === "glyphspackage";
  // A package holds version 3 or later.
  const written = format === "glyphspackage" && version < 3 ? 3 : version;
  useEffect(() => {
    if (format === "kernest") { setNotes([]); return; }
    let live = true;
    backend.saveAsCheck(format, written, font.masterId).then(
      (found) => { if (live) setNotes(found.map((n) => translateMessage(n))); },
      (e) => { if (live) setNotes([translateMessage(errorMessage(e))]); },
    );
    return () => { live = false; };
  }, [format, written, font.masterId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!folder || !name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      let r = await backend.saveCopy(folder, name.trim(), format, written, font.masterId, false);
      if (r.exists) {
        if (!(await confirm(t("Save a copy"), t("Replace {file}?", { file: baseName(r.path) }), t("Replace")))) return;
        r = await backend.saveCopy(folder, name.trim(), format, written, font.masterId, true);
      }
      onSaved(r.path);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function restore(b: Backup) {
    setError(null);
    if (!(await confirm(t("Restore this backup?"), t("The font goes back to how it was {when}. Undo brings today's version back, and the file is not written until you save.", { when: relativeDate(b.time * 1000) }), t("Restore")))) return;
    try {
      await onRestored(b.path);
      reload();
    } catch (err) {
      fail(err);
    }
  }

  const go = (id: string) => {
    setCurrent(id);
    page.current?.querySelector(`#files-${id}`)?.scrollIntoView({ block: "start" });
  };
  const nav = (id: string, label: string) => <button type="button" className={`list-item${current === id ? " is-selected" : ""}`} aria-current={current === id ? "true" : undefined} onClick={() => go(id)}>{label}</button>;
  const formats: { id: SaveFormat; label: string; hint: string }[] = [
    { id: "kernest", label: "Kernest", hint: t(".kernest. Keeps everything.") },
    { id: "glyphs", label: "Glyphs", hint: t(".glyphs, version 2 or 3") },
    { id: "glyphspackage", label: t("Glyphs package"), hint: t("Saves only changed files") },
    { id: "ufo", label: "UFO", hint: t("One weight per folder") },
  ];
  const card = (id: string, title: string, intro: ReactNode, children: ReactNode) => (
    <section id={`files-${id}`} className="files-card" aria-labelledby={`files-${id}-title`}>
      <h2 id={`files-${id}-title`}>{title}</h2>
      <p className="k-caption muted">{intro}</p>
      {children}
    </section>
  );
  const setting = (label: string, value: number, min: number, key: "backupMinutes" | "keepBackups", unit?: string) => (
    <label className="files-setting"><span>{label}</span>
      <input type="number" min={min} value={value} aria-label={unit ? `${label} (${unit})` : label} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (e.target.value !== "" && n >= min) onUser({ ...user, [key]: n }).catch(fail); }} />
      {unit && <span>{unit}</span>}
    </label>
  );

  return (
    <div ref={page} className="files-page" hidden={!visible}>
      <nav className="files-nav" aria-label={t("Files")}>
        <h1>{t("Files")}</h1>
        {nav("copy", t("Save a copy"))}
        {nav("backups", t("Backups"))}
        {nav("projects", t("Projects"))}
        <button type="button" className="list-item" onClick={onCompare}>{t("Compare fonts")}</button>
      </nav>
      <div className="files-main">
        <form id="files-copy" className="files-copy" onSubmit={save} aria-labelledby="files-copy-title">
          <h2 id="files-copy-title">{t("Save a copy")}</h2>
          <p className="k-caption muted"><bdi>{font.familyName}</bdi> · {dirty ? t("unsaved changes") : font.path ? t("saved") : t("Not saved yet")}</p>
          <div className="files-formats" role="radiogroup" aria-label={t("Format")}>
            {formats.map((f) => <label key={f.id} className={`newfont-card${format === f.id ? " is-selected" : ""}`}><input type="radio" className="sr-only" name="files-format" checked={format === f.id} onChange={() => setFormat(f.id)} /><strong>{f.label}</strong><small>{f.hint}</small></label>)}
          </div>
          {glyphs && <label className="files-version"><span className="k-caption muted">{t("Glyphs format version")}</span><select className="select" value={written} onChange={(e) => setVersion(Number(e.target.value))}>{(format === "glyphs" ? [2, 3, 4] : [3, 4]).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>}
          {format === "ufo" && font.masters.length > 1 && <p className="notice notice-warning k-label">{t("A UFO holds one weight: a copy of {master} is saved and this font stays as it is.", { master: font.masters.find((m) => m.id === font.masterId)?.name ?? "" })}</p>}
          {notes.map((n) => <p key={n} className="notice notice-warning k-label">⚠ {n}</p>)}
          <div className="files-target">
            <label><span className="k-caption muted">{t("Name")}</span><input className="text-input k-code" value={name} required aria-label={t("Name")} onChange={(e) => setName(e.target.value)} /></label>
            <button type="button" className="btn btn-secondary" title={folder || undefined} onClick={async () => { const picked = await pickImportFolder(t("Choose folder…")); if (picked) setFolder(picked); }}>{t("Choose folder…")}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !folder || !name.trim()}>{t("Save")}</button>
            <button type="button" className="icon-btn" aria-haspopup="menu" aria-label={t("More")} title={t("More")} onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setSaveMenu({ x: box.left, y: box.bottom }); }}>⋯</button>
          </div>
          {folder && <p className="k-caption muted"><bdi dir="ltr">{folder}</bdi></p>}
          {saveMenu && <ContextMenu x={saveMenu.x} y={saveMenu.y} label={t("Save")} onClose={() => setSaveMenu(null)} items={[{ label: t("Save As… (keep working in the new file)"), onSelect: onSaveAs }]} />}
        </form>
        {error && <p role="alert" className="notice notice-danger k-label">{error}</p>}
        <div className="files-columns">
          {card("backups", t("Go back in time"), t("Backups are made while you have unsaved work."), <>
            {backups && backups.length === 0 && <p className="muted">{t("No backups of this font yet.")}</p>}
            <ul className="files-list">
              {backups?.map((b) => (
                <li key={b.path}>
                  <strong>{relativeDate(b.time * 1000)}</strong>
                  <span className="muted">{changeLabel(b)}</span>
                  <button type="button" className="btn btn-link" aria-label={`${t("Look|backup")} — ${relativeDate(b.time * 1000)}`} onClick={() => onLook(b.path)}>{t("Look|backup")}</button>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={`${t("Restore")} — ${relativeDate(b.time * 1000)}`} onClick={() => restore(b)}>{t("Restore")}</button>
                </li>
              ))}
            </ul>
            <div className="files-settings">
              {setting(t("Every"), user.backupMinutes, 0, "backupMinutes", t("min|minutes"))}
              {setting(t("Keep"), user.keepBackups, 1, "keepBackups")}
              <button type="button" className="btn btn-link" onClick={() => onOpenFolder("backups")}>{t("Open folder")}</button>
            </div>
          </>)}
          {card("projects", t("Projects"), t("A saved list of styles and an export folder. The font is not changed."), <>
            <ul className="files-list">
              {projects.map((p) => (
                <li key={p.path}>
                  <button type="button" className="btn btn-link files-project" title={p.path} onClick={() => onOpenProject(p.path)}><bdi>{baseName(p.path).replace(/\.glyphsproject$/i, "")}</bdi></button>
                  <span className="muted">{p.styles > 0 && tn(p.styles, "{n} style", "{n} styles")}</span>
                  <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: baseName(p.path) })} title={t("Remove from list")} onClick={() => setProjects(forgetProject(p.path))}><CloseIcon size={12} /></button>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={`${t("Export")} — ${baseName(p.path)}`} onClick={() => onExportProject(p.path)}>{t("Export")}</button>
                </li>
              ))}
            </ul>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={onNewProject}>{t("+ Project")}</button>
              <button type="button" className="btn btn-link" onClick={() => onOpenProject()}>{t("Open…")}</button>
            </div>
          </>)}
        </div>
        {card("logs", t("If something goes wrong"), t("Kernest writes a log and offers to show it next time it opens. Nothing is sent anywhere."),
          <button type="button" className="btn btn-secondary files-logs" onClick={() => onOpenFolder("logs")}>{t("Open logs")}</button>)}
      </div>
    </div>
  );
}
