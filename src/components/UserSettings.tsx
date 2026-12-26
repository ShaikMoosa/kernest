import { useState } from "react";
import { backend, DEFAULT_USER, errorMessage, type UserSettings as User } from "../lib/backend";
import { t, translateMessage } from "../lib/i18n";

/**
 * SMO-69 · Settings › User: keeping imported glyph names, automatic backups and the
 * crash log. Backups and logs stay on this computer.
 */
export function UserSettings({ user, onChange }: { user?: User; onChange: (next: User) => Promise<void> }) {
  const current = user ?? DEFAULT_USER;
  const [minutes, setMinutes] = useState(String(current.backupMinutes));
  const [keep, setKeep] = useState(String(current.keepBackups));
  const [error, setError] = useState<string | null>(null);
  // The fields follow saved values that change elsewhere (adjusted while rendering,
  // not in an effect).
  const [shown, setShown] = useState({ minutes: current.backupMinutes, keep: current.keepBackups });
  if (shown.minutes !== current.backupMinutes || shown.keep !== current.keepBackups) {
    setShown({ minutes: current.backupMinutes, keep: current.keepBackups });
    setMinutes(String(current.backupMinutes));
    setKeep(String(current.keepBackups));
  }

  const save = async (next: User) => {
    try { await onChange(next); setError(null); }
    catch (e) { setError(translateMessage(errorMessage(e))); }
  };
  const saveMinutes = () => {
    const n = Number(minutes);
    if (!Number.isInteger(n) || n < 0 || n > 240) { setError(t("Back up every 1 to 240 minutes, or 0 for never.")); return; }
    if (n !== current.backupMinutes) save({ ...current, backupMinutes: n });
  };
  const saveKeep = () => {
    const n = Number(keep);
    if (!Number.isInteger(n) || n < 1 || n > 100) { setError(t("Keep between 1 and 100 backups.")); return; }
    if (n !== current.keepBackups) save({ ...current, keepBackups: n });
  };
  const open = (which: "logs" | "backups") => backend.openKernestFolder(which).catch((e) => setError(translateMessage(errorMessage(e))));

  return <section className="appearance-settings" aria-labelledby="user-title">
    <h3 id="user-title" className="k-title">{t("Files and backups")}</h3>
    <h4 className="k-label">{t("Importing")}</h4>
    <label className="check-row check-row-wrap">
      <input type="checkbox" checked={current.keepImportedNames} onChange={(e) => save({ ...current, keepImportedNames: e.target.checked })} />
      <span className="k-body">{t("Keep glyph names from imported files")}</span>
      <span className="k-caption muted">{t("Off: glyphs named by their code point, such as uni0041, get standard names (A); the old name becomes the production name.")}</span>
    </label>
    <label className="check-row check-row-wrap">
      <input type="checkbox" checked={current.disableAlignmentOnImport} onChange={(e) => save({ ...current, disableAlignmentOnImport: e.target.checked })} />
      <span className="k-body">{t("Turn off automatic alignment for imported files")}</span>
      <span className="k-caption muted">{t("Components stay exactly where the file put them.")}</span>
    </label>
    <h4 className="k-label">{t("Automatic backups")}</h4>
    <p className="k-caption muted">{t("While a font has unsaved changes, Kernest writes a backup copy to the Backups folder. Open a backup like any .kernest font.")}</p>
    <div className="appearance-top">
      <label className="field"><span className="k-caption muted">{t("Back up every (minutes, 0 = never)")}</span>
        <input type="number" min="0" max="240" step="1" aria-label={t("Back up every (minutes, 0 = never)")} value={minutes} onChange={(e) => setMinutes(e.target.value)} onBlur={saveMinutes} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveMinutes(); } }} />
      </label>
      <label className="field"><span className="k-caption muted">{t("Backups kept per font")}</span>
        <input type="number" min="1" max="100" step="1" aria-label={t("Backups kept per font")} value={keep} onChange={(e) => setKeep(e.target.value)} onBlur={saveKeep} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveKeep(); } }} />
      </label>
    </div>
    <div><button type="button" className="btn btn-secondary" onClick={() => open("backups")}>{t("Open Backups Folder")}</button></div>
    <h4 className="k-label">{t("Crash logs")}</h4>
    <p className="k-caption muted">{t("If Kernest stops unexpectedly or runs into an internal error, it saves a log in the Logs folder and offers it the next time it starts. Nothing is sent anywhere; attach a log to a problem report if you like.")}</p>
    <div><button type="button" className="btn btn-secondary" onClick={() => open("logs")}>{t("Open Logs Folder")}</button></div>
    {error && <p role="alert" className="notice notice-danger">{error}</p>}
  </section>;
}
