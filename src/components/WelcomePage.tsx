import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import logo from "../assets/kernest-logo.svg";
import { errorMessage, type Appearance } from "../lib/backend";
import { setShowStartAtLaunch, showStartAtLaunch } from "../lib/desktop";
import { LANGUAGES, t, translateMessage, type Lang } from "../lib/i18n";
import { loadPreset, PRESETS, savePreset, subscribePreset } from "../lib/preset";
import type { ThemePref } from "../lib/theme";
import { AddIcon, FolderIcon } from "./Icons";
import { Segmented } from "./ui/Segmented";

interface Props {
  appearance: Appearance;
  theme: ThemePref;
  language: Lang;
  onAppearance: (next: Appearance) => Promise<void>;
  onComplete: (action: StartAction | null, experience: "beginner" | "experienced") => Promise<void>;
}

const icon = (d: ReactNode) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{d}</svg>;

export type StartAction = "new" | "open" | "sample" | "import";
/** The new layout's Welcome: one page, what to start with and how to set Kernest up (SMO-542). */
export function WelcomePage({ appearance, theme, language, onAppearance, onComplete }: Props) {
  const [experience, setExperience] = useState<"beginner" | "experienced">("beginner");
  const [action, setAction] = useState<StartAction>("new");
  const [busy, setBusy] = useState(false);
  const [atLaunch, setAtLaunch] = useState(showStartAtLaunch);
  const [error, setError] = useState<string | null>(null);
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  async function run(work: () => Promise<void>) {
    setError(null);
    try { await work(); }
    catch (e) { setError(translateMessage(errorMessage(e))); setBusy(false); }
  }
  const complete = (choice: StartAction | null) => { setBusy(true); run(() => onComplete(choice, experience)); };

  const choices: { id: StartAction; icon: ReactNode; title: string; about: string }[] = [
    { id: "new", icon: <AddIcon />, title: t("Start a new font"), about: t("Name it, pick letters, draw.") },
    { id: "sample", icon: icon(<><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><rect x="14" y="14" width="6" height="6" /></>), title: t("Explore the sample font"), about: t("Six short lessons on real letters.") },
    { id: "open", icon: <FolderIcon />, title: t("Open a font"), about: t("Open a .kernest font") },
    { id: "import", icon: icon(<path d="M12 3v13m-4-4 4 4 4-4M4 16v5h16v-5" />), title: t("Import from elsewhere"), about: t("Glyphs, UFO, designspace or compiled fonts") },
  ];

  return (
    <form className="welcome-page" aria-labelledby="welcome-question" onSubmit={(e) => { e.preventDefault(); complete(action); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !busy) { e.stopPropagation(); complete(null); } }}>
      <aside className="welcome-page-intro">
        <img src={logo} alt={t("Kernest logo")} className="welcome-logo" />
        <h1>{t("Make your first font")}</h1>
        <p>{t("Draw a few letters, reuse them for the rest, and export a font you can install. Free, open source, works offline.")}</p>
      </aside>
      <div className="welcome-page-main">
        <h2 id="welcome-question">{t("How would you like to start?")}</h2>
        <div className="welcome-page-choices">
          {choices.map((c) => (
            <button key={c.id} ref={c.id === "new" ? first : undefined} type="button" className={`start-choice${action === c.id ? " is-selected" : ""}`} aria-pressed={action === c.id} onClick={() => setAction(c.id)}>
              <span className="start-choice-icon">{c.icon}</span><strong>{c.title}</strong><small>{c.about}</small>
            </button>
          ))}
        </div>
        <h3 className="k-subtitle">{t("Set it up for you")}</h3>
        <div className="welcome-page-setup">
          <span>{t("I am")}</span>
          <Segmented label={t("I am")} value={experience} onChange={setExperience} options={[{ value: "beginner", label: t("New to type design") }, { value: "experienced", label: t("Experienced") }]} />
          <span>{t("Shortcuts like")}</span>
          <Segmented label={t("Shortcuts like")} value={preset} onChange={savePreset} options={PRESETS.map((p) => ({ value: p.id, label: p.name }))} />
          <span>{t("Theme")}</span>
          <Segmented label={t("Theme")} value={theme} onChange={(to) => run(() => onAppearance({ ...appearance, theme: to }))} options={[{ value: "system", label: "Windows" }, { value: "light", label: t("Light") }, { value: "dark", label: t("Dark") }]} />
          <span>{t("Language")}</span>
          <select className="select" aria-label={t("Language")} value={language} onChange={(e) => run(() => onAppearance({ ...appearance, language: e.target.value as Lang }))}>{LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        </div>
        {error && <p role="alert" className="notice notice-danger">{error}</p>}
        <footer>
          <label className="check-row" title={t("You can restart the tour from Help at any time.")}><input type="checkbox" checked={atLaunch} onChange={(e) => { setAtLaunch(e.target.checked); setShowStartAtLaunch(e.target.checked); }} /><span className="k-body">{t("Show Home when Kernest opens")}</span></label>
          <span className="spacer" />
          <button type="button" className="btn btn-link" disabled={busy} onClick={() => complete(null)}>{t("Skip")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t("Opening…") : t("Continue")}</button>
        </footer>
      </div>
    </form>
  );
}
