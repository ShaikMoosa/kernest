import { useEffect, useRef, useState } from "react";
import { errorMessage, type Milestone, type Onboarding, type UpdateInfo } from "../lib/backend";
import { handbookPages, type HelpPage as Heading } from "../lib/search";
import { matching } from "../lib/menuFilter";
import { t, translateMessage } from "../lib/i18n";
import { lessons, type LessonId } from "../lib/lessons";
import { SearchIcon } from "./Icons";

interface Props {
  visible: boolean;
  onboarding: Onboarding;
  onStartAgain: () => Promise<void>;
  /** Takes you to where a checklist step is done. */
  onShow: (step: number) => void;
  updates: { enabled: boolean; beta: boolean };
  info: UpdateInfo | null;
  onToggle: (enabled: boolean) => Promise<void>;
  onBeta: (beta: boolean) => Promise<void>;
  onCheck: () => Promise<void>;
  onHandbook: (anchor?: string) => void;
  onShortcuts: () => void;
  onWhatsNew: () => void;
  onReport: () => void;
  onAbout: () => void;
  /** Goes to the screen a lesson talks about; nothing if the font can't, such as with no "O". */
  onTry: (lesson: LessonId) => (() => void) | undefined;
}

/** The lesson cards' pictures: our own O, n, V and H. */
const art: Record<LessonId, string> = {
  overshoot: "M55.8 34.9C55.8 22.8 46.6 13.2 35 13.2S14.2 22.8 14.2 34.9 23.4 56.6 35 56.6 55.8 47.1 55.8 34.9ZM50.4 34.9C50.4 44.3 43.6 51.7 35 51.7S19.6 44.3 19.6 34.9 26.4 18.1 35 18.1 50.4 25.5 50.4 34.9Z",
  arches: "M23.7 56H29.1V25.9H23.7ZM41.2 56H46.6V37.3C46.6 29.8 42.1 25.3 35.8 25.3 32.1 25.3 30.9 27.1 29.1 30.7V36.7C29.8 32.2 31.8 30.2 34.5 30.2 38.3 30.2 41.2 32.2 41.2 37.3Z",
  kerning: "M16.9 13.8H22.8L37.9 56H32.1ZM53.1 13.8H47.2L32.1 56H37.9Z",
  colour: "M19.3 56H24.8V13.8H19.3ZM45.2 56H50.7V13.8H45.2ZM24.8 37.4H45.2V32.5H24.8Z",
};

/** The checklist, in the order of the tour's steps. */
const steps = (): { id: Milestone; title: string; hint: string }[] => [
  { id: "created", title: t("Make a font"), hint: t("Name it and pick letters") },
  { id: "drawn", title: t("Draw n and o"), hint: t("They shape most of the others") },
  { id: "built", title: t("Build h, m, u, r"), hint: t("From the parts of n") },
  { id: "spaced", title: t("Space a word"), hint: t("Fix the gaps in “humour”") },
  { id: "instance", title: t("Add a bold"), hint: t("Draw it beside Regular") },
  { id: "exported", title: t("Export"), hint: t("Install it and type") },
];

/** The Help page: first steps, the Handbook and updates (SMO-542). */
export function HelpPage({ visible, onboarding, onStartAgain, onShow, updates, info, onToggle, onBeta, onCheck, onHandbook, onShortcuts, onWhatsNew, onReport, onAbout, onTry }: Props) {
  const [query, setQuery] = useState("");
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<LessonId | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cards = useRef<Partial<Record<LessonId, HTMLButtonElement | null>>>({});
  const back = useRef<LessonId | null>(null);
  // For the keyboard and screen readers, a lesson starts at its title, and
  // "All lessons" goes back to that lesson's card.
  useEffect(() => {
    if (reading) titleRef.current?.focus();
    else if (back.current) { cards.current[back.current]?.focus(); back.current = null; }
  }, [reading]);
  useEffect(() => {
    let live = true;
    import("../../docs/HANDBOOK.md?raw").then((m) => { if (live) setHeadings(handbookPages(m.default)); }, () => {});
    return () => { live = false; };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await action(); } catch (e) { setError(translateMessage(errorMessage(e))); } finally { setBusy(false); }
  };
  const list = steps();
  const done = list.filter((s) => onboarding.completed.includes(s.id)).length;
  const next = list.findIndex((s) => !onboarding.completed.includes(s.id));
  const found = query.trim() ? matching(headings, query).slice(0, 20) : null;
  const all = lessons();
  const lesson = all.find((l) => l.id === reading);
  const after = lesson && all[all.indexOf(lesson) + 1];
  const tryIt = lesson && onTry(lesson.id);
  const nav = (label: string, onClick: () => void, on = false) => <button type="button" className={`list-item${on ? " is-selected" : ""}`} aria-current={on ? "true" : undefined} onClick={onClick}>{label}</button>;
  const status = info?.available && info.latestVersion ? t("Kernest {version} is available.", { version: info.latestVersion })
    : info && !info.error ? t("You have the latest version.")
      : t("Kernest {version}", { version: __APP_VERSION__ });

  return (
    <div className="help-page" hidden={!visible}>
      <nav className="extras-nav" aria-label={t("Help")}>
        <h1>{t("Help")}</h1>
        <label className="search">
          <SearchIcon size={14} />
          <input type="search" placeholder={t("Search help")} aria-label={t("Search help")} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {nav(t("Start here"), () => { setQuery(""); setReading(null); }, !found && !lesson)}
        {nav(t("Handbook"), () => onHandbook())}
        {nav(t("Shortcuts"), onShortcuts)}
        {nav(t("What’s new"), onWhatsNew)}
        {nav(t("Report a problem"), onReport)}
        {nav(t("About"), onAbout)}
        <p className="help-version">{t("Kernest {version} · Apache 2.0", { version: __APP_VERSION__ })}</p>
      </nav>
      <div className="extras-main">
        {found ? (
          <section aria-labelledby="help-found">
            <h2 id="help-found">{t("In the Handbook")}</h2>
            {found.length === 0 && <p className="muted">{t("Nothing here.")}</p>}
            <ul className="help-found">
              {found.map((h) => <li key={h.anchor}><button type="button" className="list-item" onClick={() => onHandbook(h.anchor)}><span dir="ltr">{h.label}</span>{h.path && <span className="muted" dir="ltr">{h.path}</span>}</button></li>)}
            </ul>
          </section>
        ) : lesson ? (
          <article className="help-lesson" aria-labelledby="help-lesson-title">
            <button type="button" className="btn btn-link" onClick={() => { back.current = lesson.id; setReading(null); }}>{t("All lessons")}</button>
            <header>
              <h1 id="help-lesson-title" ref={titleRef} tabIndex={-1}>{lesson.title}</h1>
              <p className="k-caption muted">{t("{n} min", { n: lesson.minutes })}</p>
            </header>
            {lesson.parts.map((part) => <section key={part.heading}><h2>{part.heading}</h2><p>{part.text}</p></section>)}
            <div className="help-lesson-foot">
              {tryIt && <button type="button" className="btn btn-primary" onClick={tryIt}>{lesson.tryIt}</button>}
              {after && <button type="button" className="btn btn-secondary" onClick={() => setReading(after.id)}>{t("Next lesson: {title}", { title: after.title })}</button>}
            </div>
          </article>
        ) : (
          <>
            <header className="extras-head">
              <div><h1>{t("Your first font")}</h1><p className="k-caption muted">{t("{n} of 6 done", { n: done })}</p></div>
              <span className="spacer" />
              <button type="button" className="btn btn-link help-again" disabled={busy} onClick={() => run(onStartAgain)}>{t("Start again")}</button>
            </header>
            <ol className="help-steps">
              {list.map((s, i) => {
                const ok = onboarding.completed.includes(s.id);
                return (
                  <li key={s.id} className="extras-card">
                    <div className="extras-card-title">
                      <span className={`extras-badge${ok ? " is-ready" : ""}`}>{i + 1}</span><h2>{s.title}</h2>
                      {ok && <span className="extras-badge is-ready">{t("Done")}</span>}
                    </div>
                    <p className="k-caption muted">{s.hint}</p>
                    {i === next && <button type="button" className="btn btn-primary" aria-label={`${t("Show me")} — ${s.title}`} onClick={() => onShow(i)}>{t("Show me")}</button>}
                  </li>
                );
              })}
            </ol>
            <section aria-labelledby="help-lessons-title">
              <h2 id="help-lessons-title">{t("Short lessons")}</h2>
              <ul className="help-lessons">
                {all.map((l) => (
                  <li key={l.id}>
                    <button type="button" className="extras-card" ref={(el) => { cards.current[l.id] = el; }} onClick={() => setReading(l.id)}>
                      <span className="help-lesson-art"><svg viewBox="0 0 70 70" width="70" height="70" aria-hidden="true"><path d={art[l.id]} /></svg></span>
                      <strong>{l.title}</strong>
                      <span className="k-caption muted">{t("{n} min", { n: l.minutes })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <div className="help-columns">
              <section className="extras-box" aria-labelledby="help-new">
                <h2 id="help-new">{t("What's new in {version}", { version: __APP_VERSION__ })}</h2>
                <p className="k-caption muted">{t("The release notes are on GitHub.")}</p>
                <button type="button" className="btn btn-secondary" onClick={onWhatsNew}>{t("Read")}</button>
              </section>
              <section className="extras-box" aria-labelledby="help-updates">
                <h2 id="help-updates">{t("Updates")}</h2>
                <div className="scripts-row"><span className="k-caption">{status}</span><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(onCheck)}>{busy ? t("Checking…") : t("Check now")}</button></div>
                <label className="scripts-row"><span className="k-caption">{t("Look for updates once a day")}</span><input type="checkbox" role="switch" className="switch" checked={updates.enabled} disabled={busy} onChange={(e) => { const on = e.target.checked; run(() => onToggle(on)); }} /></label>
                <label className="scripts-row"><span className="k-caption">{t("Offer test versions")}</span><input type="checkbox" role="switch" className="switch" checked={updates.beta} disabled={busy} onChange={(e) => { const on = e.target.checked; run(() => onBeta(on)); }} /></label>
                {(error || info?.error) && <p role="alert" className="notice notice-warning k-label">{error ?? translateMessage(info!.error!)}</p>}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
