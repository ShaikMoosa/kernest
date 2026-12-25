import { useEffect, useState } from "react";
import { backend, errorMessage, type PythonModule, type ScriptEntry } from "../lib/backend";
import { scriptActionId } from "../lib/shortcuts";
import { t } from "../lib/i18n";

/** Offered by name, since many font scripts need them. */
const SUGGESTED = ["fontTools"];

// Python package names ignore case and treat - _ . alike.
const same = (a: string, b: string) => a.toLowerCase().replace(/[-_.]+/g, "-") === b.toLowerCase().replace(/[-_.]+/g, "-");

interface Props {
  scripts: ScriptEntry[];
  shortcuts: Record<string, string>;
  onShortcuts: () => void;
}

/** The macro panel's right column: scripts with their keys, and Python modules (SMO-475). */
export function ScriptSidebar({ scripts, shortcuts, onShortcuts }: Props) {
  const [modules, setModules] = useState<PythonModule[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    backend.listPythonModules().then(setModules, (e) => setError(errorMessage(e)));
  }, []);

  const install = (wanted: string) => {
    setBusy(wanted);
    setError(null);
    backend.installPythonModule(wanted).then(
      (list) => { setModules(list); setName(""); setBusy(null); },
      (e) => { setError(errorMessage(e)); setBusy(null); },
    );
  };

  return (
    <aside className="script-sidebar">
      <h3 className="k-label">{t("Scripts")}</h3>
      {scripts.length === 0 && <p className="k-caption muted">{t("No scripts in the Scripts folder yet.")}</p>}
      <ul className="script-rows">
        {scripts.map((s) => (
          <li key={s.path} title={s.doc ?? undefined}>
            <span className="k-label">{s.name}</span>
            <button type="button" className="btn btn-link btn-sm" onClick={onShortcuts}>{shortcuts[scriptActionId(s)] || t("assign…")}</button>
          </li>
        ))}
      </ul>
      {scripts.length > 0 && <p className="k-caption muted">{t("Hover shows the script's description.")}</p>}

      <h3 className="k-label">{t("Python modules")}</h3>
      <ul className="script-rows">
        {modules.map((m) => (
          <li key={m.name}>
            <span className="k-label">{m.name}</span>
            <span className="k-caption muted" title={m.version}>{t("installed ✓")}</span>
          </li>
        ))}
        {SUGGESTED.filter((s) => !modules.some((m) => same(m.name, s))).map((s) => (
          <li key={s}>
            <span className="k-label">{s}</span>
            <button type="button" className="btn btn-link btn-sm" disabled={busy !== null} onClick={() => install(s)}>{busy === s ? t("Installing…") : t("Install")}</button>
          </li>
        ))}
      </ul>
      <form className="script-install" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) install(name.trim()); }}>
        <input className="text-input" value={name} placeholder={t("Module name")} aria-label={t("Module name")} spellCheck={false} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={!name.trim() || busy !== null}>{busy !== null && busy === name.trim() ? t("Installing…") : t("Install")}</button>
      </form>
      {error && <p className="notice notice-danger k-caption" role="alert">{error}</p>}
      <p className="k-caption muted">{t("Modules are downloaded from the Python Package Index. Install only ones you trust.")}</p>
    </aside>
  );
}
