// The Export screen's Full check (SMO-540): what the source and the built fonts get
// wrong, sorted into Must fix, Should fix, Good to know and Passed, in plain words.
// A fix button appears only where the fix can't damage a drawing.
import { useCallback, useEffect, useRef, useState } from "react";
import { backend, errorMessage, isTauri, type DocStatus, type ExportFormats, type FullCheck, type QualityCheck } from "../lib/backend";
import { pickQualityReportPath } from "../lib/desktop";
import { t, tn, translateMessage } from "../lib/i18n";
import { category, CATEGORIES, explanation } from "./QualityDialog";

type Level = "must" | "should" | "know";

interface Action {
  label: string;
  run: () => void;
}

interface Item {
  id: string;
  level: Level;
  title: string;
  why: string;
  actions: Action[];
  glyphs: string[];
  /** The checker's own words. */
  details: string[];
}

interface Props {
  version: number;
  /** False while the Export tab is behind another. */
  visible: boolean;
  variable: boolean;
  statics: boolean;
  formats: ExportFormats;
  instances: string[];
  leaveEmpty: boolean;
  familyName: string;
  glyphNames: string[];
  onLeaveEmpty: (leave: boolean) => void;
  /** Resolves once the screens have the changed font. */
  onChanged: (status: DocStatus) => unknown;
  onGlyph: (name: string) => void;
  onAddDesigner: () => void;
  onBack: () => void;
}

/** Plain words for the checks a font is likely to trip, and how much each matters. */
function plain(id: string): { level: Level; title: string; why: string } | null {
  switch (id) {
    case "kernest/readable_font": return { level: "must", title: t("A font file can’t be read"), why: t("Apps will refuse to open it.") };
    case "whitespace_glyphs": return { level: "should", title: t("A space character is missing"), why: t("Some apps show a box where a space should be.") };
    case "empty_letters": return { level: "know", title: t("Some letters are empty"), why: t("They show as blank.") };
    case "family/win_ascent_and_descent": return { level: "should", title: t("Tall or deep letters may be cut off"), why: t("Windows clips what reaches past the font’s line limits.") };
    case "os2_metrics_match_hhea": return { level: "should", title: t("Line spacing differs between systems"), why: t("Text can sit differently on a Mac and on Windows.") };
    case "linegaps": return { level: "should", title: t("An extra line gap is set"), why: t("Line spacing can differ between apps.") };
    case "contour_count": return { level: "should", title: t("Some glyphs have an unusual number of shapes"), why: t("A part may be missing or drawn twice.") };
    case "name/repeating_characters": return { level: "should", title: t("A font name looks mistyped"), why: t("A letter repeats several times in a row.") };
    case "rupee": return { level: "know", title: t("No Indian rupee sign"), why: t("Fonts used in India are expected to have it.") };
    case "overlaps_bit": return { level: "know", title: t("Overlapping shapes aren’t marked"), why: t("Some old apps draw holes where shapes overlap.") };
    case "opentype/monospace": return { level: "should", title: t("Fixed-width details disagree"), why: t("Some apps may space the font wrongly.") };
    case "opentype/hmtx_cff_num_glyphs": return { level: "should", title: t("The width table doesn’t list every glyph"), why: t("Some apps may read widths wrongly.") };
    case "case_mapping": return { level: "should", title: t("Some letters have no partner in the other case"), why: t("Changing text to capitals or small letters can fail.") };
    case "gpos_kerning_info": return { level: "know", title: t("The font has no kerning"), why: t("Pairs such as AV can look far apart.") };
    case "opentype/STAT/ital_axis": return { level: "know", title: t("Italic axis details are missing"), why: t("Some design apps may not pair the italic with the upright.") };
    case "opentype/fsselection_wws": return { level: "know", title: t("A style naming flag is not set"), why: t("Some apps may group the styles differently.") };
    default: return null;
  }
}

/** One entry for each check, however many files it spoke about. */
function byCheck(checks: QualityCheck[]): QualityCheck[][] {
  const groups = new Map<string, QualityCheck[]>();
  for (const check of checks) groups.set(check.id, [...(groups.get(check.id) ?? []), check]);
  return [...groups.values()];
}

const LEVELS: Level[] = ["must", "should", "know"];
const levelName = (level: Level) => ({ must: t("Must fix"), should: t("Should fix"), know: t("Good to know") })[level];

export function FullCheckScreen(props: Props) {
  const { version, visible, variable, statics, formats, instances, leaveEmpty, familyName, glyphNames, onLeaveEmpty, onChanged, onGlyph, onAddDesigner, onBack } = props;
  const [general, setGeneral] = useState(true);
  const [opentype, setOpentype] = useState(true);
  const [result, setResult] = useState<FullCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept apart: the check that follows a fix must not wipe out why the fix failed.
  const [fixError, setFixError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  const [allPassed, setAllPassed] = useState(false);
  const [again, setAgain] = useState(0);
  // While fixes run, so that several of them lead to one new check.
  const [fixing, setFixing] = useState(false);
  const sequence = useRef(0);
  const asked = useRef("");
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);

  // The general profile holds the OpenType one.
  const profile = general ? "universal" : opentype ? "opentype" : null;
  const request = JSON.stringify([version, leaveEmpty, profile, again, variable, statics, formats, instances]);
  useEffect(() => {
    // Runs when something it reads has changed, once the screen is in front.
    if (!visible || fixing || asked.current === request) return;
    asked.current = request;
    const mine = ++sequence.current;
    setBusy(true); setError(null); setSaved(null);
    backend.fullCheck(variable, statics, formats, instances, leaveEmpty, profile).then(
      (r) => { if (mine === sequence.current) { setResult(r); setBusy(false); } },
      (e) => { if (mine === sequence.current) { setError(errorMessage(e)); setBusy(false); } },
    );
  }, [visible, fixing, request, variable, statics, formats, instances, leaveEmpty, profile]);

  const fix = useCallback(async (kinds: ("direction" | "notdef" | "spacing")[]) => {
    setBusy(true); setFixing(true); setError(null); setFixError(null);
    try {
      // Waited for, so the next check reads the fix.
      const drawn = kinds.filter((k) => k !== "spacing");
      if (drawn.length) await onChanged(await backend.fixCheck(drawn));
      if (kinds.includes("spacing")) await onChanged((await backend.updateMetrics()).status);
    } catch (e) {
      setFixError(errorMessage(e));
    } finally {
      setBusy(false);
      setFixing(false);
    }
  }, [onChanged]);

  const source = result?.source;
  const items: Item[] = [];
  const show = (names: string[]): Action[] => (names.length ? [{ label: t("Show"), run: () => onGlyph(names[0]) }] : []);
  const add = (item: Partial<Item> & Pick<Item, "id" | "level" | "title" | "why">) => items.push({ actions: [], glyphs: [], details: [], ...item });
  if (result && source) {
    if (result.problems.length) add({ id: "build", level: "must", title: tn(result.problems.length, "{n} problem stops part of the export", "{n} problems stop parts of the export"), why: t("Those files are not made until this is put right."), details: result.problems.map((p) => translateMessage(p)) });
    if (result.checkError) add({ id: "checker", level: "should", title: t("A check could not finish"), why: t("This check could not finish. Its result is unknown."), details: [translateMessage(result.checkError)] });
    if (source.emptyNotdef) {
      const draw = { label: t("Draw my own"), run: () => onGlyph(".notdef") };
      add({ id: "notdef", level: "must", title: t("“.notdef” is empty"), why: source.notdefLocked ? t("“.notdef” is locked, so no box can be added. Unlock it first.") : t("When a letter is missing, apps show this shape. If it is empty, people see nothing and think text was lost."), glyphs: [".notdef"], actions: source.notdefLocked ? [draw] : [{ label: t("Add this box"), run: () => fix(["notdef"]) }, draw] });
    }
    const designer = source.hasDesigner ? null : { id: "designer", level: "should" as const, title: t("No designer name"), why: t("Font libraries ask for it."), actions: [{ label: t("Add"), run: onAddDesigner }] };
    if (designer) add(designer);
    const wrong = source.wrongDirection;
    if (wrong.length) add({ id: "direction", level: "should", title: tn(wrong.length, "{n} glyph has a path that runs the wrong way", "{n} glyphs have paths that run the wrong way"), why: t("Holes may fill in. Locked glyphs are left as they are."), glyphs: wrong, actions: [{ label: t("Fix all"), run: () => fix(["direction"]) }] });
    const open = source.openPaths;
    if (open.length) add({ id: "open", level: "should", title: tn(open.length, "{n} glyph has an open path", "{n} glyphs have open paths"), why: t("An open path isn’t filled. Close it or remove it by hand."), glyphs: open, actions: show(open) });
    const stale = source.outOfSync;
    if (stale.length) add({ id: "spacing", level: "should", title: tn(stale.length, "{n} glyph has linked spacing to update", "{n} glyphs have linked spacing to update"), why: t("Its spacing no longer matches the glyph it follows."), glyphs: stale, actions: [{ label: t("Update spacing"), run: () => fix(["spacing"]) }] });
    const empty = source.empty;
    if (empty.length) add({ id: "empty", level: "know", title: leaveEmpty ? tn(empty.length, "{n} empty glyph will be left out", "{n} empty glyphs will be left out") : tn(empty.length, "{n} glyph is empty", "{n} glyphs are empty"), why: leaveEmpty ? t("Only this export goes without them.") : t("They show as blank."), glyphs: empty, actions: [...show(empty), leaveEmpty ? { label: t("Keep them"), run: () => onLeaveEmpty(false) } : { label: t("Leave them out"), run: () => onLeaveEmpty(true) }] });
  }
  const passed: QualityCheck[] = [];
  let skipped = 0;
  for (const group of byCheck(result?.report?.checks ?? [])) {
    const found = (status: string) => group.filter((c) => c.status === status);
    const bad = [...found("FAIL"), ...found("ERROR"), ...found("WARN"), ...found("INFO")];
    if (!bad.length) {
      if (found("PASS").length) passed.push(group[0]); else skipped++;
      continue;
    }
    const { id, status, title } = bad[0];
    // Said already, by name, from the source.
    if ((id === "empty_letters" && source?.empty.length) || (id === "mandatory_glyphs" && source?.emptyNotdef)) continue;
    const known = plain(id);
    const level: Level = status === "ERROR" ? "should" : status === "INFO" ? "know" : known?.level ?? (status === "FAIL" ? "must" : "should");
    const glyphs = [...new Set(bad.flatMap((c) => c.glyphs))].filter((g) => glyphNames.includes(g));
    add({
      id, level, glyphs,
      title: status === "ERROR" ? t("A check could not finish") : known?.title ?? t(title),
      why: status === "ERROR" ? explanation(bad[0]) : known?.why ?? explanation(bad[0]),
      actions: show(glyphs),
      details: bad.flatMap((c) => c.messages.map((m) => `${c.file ? `${c.file}: ` : ""}${m.code ? `[${m.code}] ` : ""}${m.message}`)),
    });
  }
  items.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  const shown = items.filter((i) => !ignored.has(i.id));
  const hidden = items.length - shown.length;
  const count = (level: Level) => shown.filter((i) => i.level === level).length;
  const current = shown.find((i) => i.id === selected) ?? shown[0];
  const safe = [
    ...(source?.emptyNotdef && !source.notdefLocked && !ignored.has("notdef") ? ["notdef" as const] : []),
    ...(source?.wrongDirection.length && !ignored.has("direction") ? ["direction" as const] : []),
  ];

  const save = async () => {
    if (!result?.report) return;
    try {
      const path = await pickQualityReportPath(familyName);
      if (path) setSaved(await backend.saveQualityReport(path, result.report));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const must = count("must");
  const headline = !result
    ? t("Checking…")
    : must
      ? tn(must, "{n} thing to fix before you share it", "{n} things to fix before you share it")
      : shown.length ? t("Nothing you must fix") : t("No problems found");

  return (
    <div className="export-screen fck">
      <div className="fck-columns">
        <aside className="fck-side" aria-label={t("Check")}>
          <h2 className="k-subtitle">{t("Check")}</h2>
          <button ref={back} type="button" className="btn btn-secondary btn-sm" onClick={onBack}>{t("Back to Export")}</button>
          <section aria-labelledby="fck-results">
            <h3 id="fck-results" className="k-body-strong">{t("Results")}</h3>
            <ul className="fck-counts">
              {LEVELS.map((level) => <li key={level}><span className={`fck-count is-${level}`}>{count(level)}</span><span className="k-body">{levelName(level)}</span></li>)}
              <li><span className="fck-count is-passed">{passed.length}</span><span className="k-body">{t("Passed")}</span></li>
            </ul>
          </section>
          <fieldset className="fck-for" disabled={busy}>
            <legend className="k-body-strong">{t("Check for")}</legend>
            <label className="check-row"><input type="checkbox" checked={general} onChange={(e) => setGeneral(e.target.checked)} /> <span className="k-body">{t("General quality")}</span></label>
            <label className="check-row"><input type="checkbox" checked={opentype || general} disabled={general} onChange={(e) => setOpentype(e.target.checked)} /> <span className="k-body">{t("OpenType rules")}</span></label>
          </fieldset>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setFixError(null); setAgain((n) => n + 1); }}>{t("Check again")}</button>
          <button type="button" className="btn btn-secondary" disabled={busy || !result?.report || !isTauri} onClick={save}>{t("Save report…")}</button>
        </aside>

        <div className="fck-main">
          <div className="fck-head">
            <div>
              <h2 className="k-subtitle" aria-live="polite">{headline}</h2>
              <p className="k-caption muted">{busy ? t("Building the fonts aside and checking them…") : t("Checked on fonts built for the check. Your files are not changed.")}</p>
            </div>
            {safe.length > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => fix(safe)}>{t("Fix what’s safe")}</button>}
          </div>
          {busy && <progress className="busy-bar" aria-label={t("Checking…")} />}
          {error && <p role="alert" className="notice notice-danger k-label">{translateMessage(error)}</p>}
          {fixError && <p role="alert" className="notice notice-danger k-label">{translateMessage(fixError)}</p>}
          {saved && <output className="notice k-label">{t("Saved to {path}", { path: saved })}</output>}

          {shown.length > 0 && (
            <ul className="fck-list">
              {shown.map((item) => (
                <li key={item.id} className={`check-card fck-item${item === current ? " is-selected" : ""}`}>
                  <button type="button" className="fck-pick" aria-pressed={item === current} onClick={() => setSelected(item.id)}>
                    <span className={`fck-level is-${item.level}`}>{levelName(item.level)}</span>
                    <span className="fck-text"><strong className="k-body">{item.title}</strong><small className="k-caption muted">{item.why}</small></span>
                  </button>
                  {item.actions[0] && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} aria-label={t("{action}: {what}", { action: item.actions[0].label, what: item.title })} onClick={item.actions[0].run}>{item.actions[0].label}</button>}
                </li>
              ))}
            </ul>
          )}
          {hidden > 0 && <p className="k-caption muted fck-ignored">{tn(hidden, "{n} finding ignored", "{n} findings ignored")} <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIgnored(new Set())}>{t("Show again")}</button></p>}

          {passed.length > 0 && (
            <section className="exs-card" aria-labelledby="fck-passed">
              <h3 id="fck-passed" className="k-body-strong">{t("Passed")}</h3>
              <p className="fck-chips">
                {CATEGORIES.filter(([id]) => passed.some((c) => category(c) === id)).map(([id, label]) => <span key={id} className="fck-chip">{t(label)}</span>)}
              </p>
              {allPassed && <ul className="fck-passed">{passed.map((c) => <li key={c.id} className="k-caption">{t(c.title)}</li>)}</ul>}
              <button type="button" className="btn btn-secondary btn-sm" aria-expanded={allPassed} onClick={() => setAllPassed(!allPassed)}>{allPassed ? t("Hide the list") : tn(passed.length, "Show {n} check", "Show all {n}")}</button>
              {skipped > 0 && <p className="k-caption muted">{tn(skipped, "{n} check did not apply and was skipped.", "{n} checks did not apply and were skipped.")}</p>}
            </section>
          )}
        </div>

        <aside className="fck-detail" aria-label={t("About this finding")}>
          {current && (
            <>
              <div className="fck-about">
                <h3 className="k-body-strong">{current.title}</h3>
                <span className={`fck-level is-${current.level}`}>{levelName(current.level)}</span>
              </div>
              {current.id === "notdef" && !source?.notdefLocked && (
                <svg className="fck-box" viewBox="0 0 120 160">
                  <title>{t("The box that would be drawn")}</title>
                  <path fillRule="evenodd" d="M25 20h70v120H25z M33 28v104h54V28z" />
                </svg>
              )}
              <h4 className="k-label">{t("Why it matters")}</h4>
              <p className="k-body">{current.why}</p>
              {current.glyphs.length > 0 && (
                <p className="quality-glyphs">
                  <span className="k-caption muted">{t("Show glyph")}</span>
                  {current.glyphs.slice(0, 12).map((g) => <button key={g} type="button" className="btn btn-secondary btn-sm" onClick={() => onGlyph(g)}><bdi>{g}</bdi></button>)}
                  {current.glyphs.length > 12 && <span className="k-caption muted">{tn(current.glyphs.length - 12, "and {n} more", "and {n} more")}</span>}
                </p>
              )}
              <div className="fck-actions">
                {current.actions.map((a, i) => <button key={a.label} type="button" className={`btn ${i ? "btn-secondary" : "btn-primary"}`} disabled={busy} onClick={a.run}>{a.label}</button>)}
                <button type="button" className="btn btn-secondary" onClick={() => setIgnored((s) => new Set(s).add(current.id))}>{t("Ignore")}</button>
              </div>
              {current.details.length > 0 && <details><summary className="k-caption">{t("Technical details (original checker output)")}</summary><pre>{current.details.join("\n")}</pre></details>}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
