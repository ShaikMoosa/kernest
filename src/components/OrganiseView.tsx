import { useEffect, useRef, useState } from "react";
import { errorMessage, type ClipGlyph, type PasteMode, type PasteParts } from "../lib/backend";
import { readGlyphClipboard } from "../lib/glyphClipboard";
import { t, tn } from "../lib/i18n";
import { moveBefore, planRename, type RenameMode } from "../lib/organise";
import { Card } from "./ui/Card";
import { Segmented } from "./ui/Segmented";
import { Switch } from "./ui/Switch";

export type OrganiseTab = "rename" | "order" | "paste";

interface Props {
  /** The tab a menu asked for; `seq` changes each time one asks. */
  asked: { tab: OrganiseTab; seq: number };
  /** Every glyph name, in glyph order. */
  allNames: string[];
  /** The glyphs selected in the grid, in glyph order. */
  selection: string[];
  masterId: string;
  onClose: () => void;
  onRename: (renames: Record<string, string>) => Promise<void>;
  onReorder: (order: string[]) => Promise<void>;
  onPaste: (mode: PasteMode, targets: string[], glyphs: ClipGlyph[], bases: ClipGlyph[], parts?: PasteParts) => Promise<void>;
}

const EXAMPLE_ENDING = ".ss01";
/** Where a paste goes. */
type Into = "same-name" | "selection" | "add" | "components";

/** What a paste into existing glyphs brings; all of it means the whole glyph. */
type Part = keyof Omit<PasteParts, "masterId">;
/** Drawn in the design; "Spacing" is the width and both sidebearings together. */
const BRING: [Part[], string][] = [[["outlines"], "Outlines"], [["anchors"], "Anchors"], [["width", "lsb", "rsb"], "Spacing"]];
/** Under More. */
const BRING_MORE: [Part[], string][] = [[["width"], "Width"], [["lsb"], "LSB"], [["rsb"], "RSB"], [["metricsKeys"], "Metrics keys"], [["groups"], "Kerning groups"]];
const ALL: PasteParts = { masterId: null, outlines: true, anchors: true, width: true, lsb: true, rsb: true, metricsKeys: true, groups: true };

/** The Rename and organise, shown where the grid is (SMO-535). */
export function OrganiseView({ asked, allNames, selection, masterId, onClose, onRename, onReorder, onPaste }: Props) {
  const [tab, setTab] = useState<OrganiseTab>(asked.tab);
  const [seen, setSeen] = useState(asked.seq);
  const [mode, setMode] = useState<RenameMode>("replace");
  const [scope, setScope] = useState<"selection" | "all">(selection.length ? "selection" : "all");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [suffix, setSuffix] = useState("");
  const [regex, setRegex] = useState(false);
  const [order, setOrder] = useState(allNames);
  const [asText, setAsText] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [into, setInto] = useState<Into>("same-name");
  const [bring, setBring] = useState<PasteParts>(ALL);
  const [thisMaster, setThisMaster] = useState(false);
  const [clip, setClip] = useState<{ glyphs: ClipGlyph[]; bases: ClipGlyph[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  if (seen !== asked.seq) {
    setSeen(asked.seq);
    setTab(asked.tab);
    setError(null);
  }
  // An order draft is for one set of names in one order: undo, adding or deleting starts it again.
  const names = allNames.join(" ");
  const [draftOf, setDraftOf] = useState(names);
  if (draftOf !== names) {
    setDraftOf(names);
    setOrder(allNames);
    setAsText(null);
  }

  useEffect(() => {
    // Esc in the sidebar or the right panel belongs to what is being typed there.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && (e.target === document.body || box.current?.contains(e.target as Node))) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    let cancelled = false;
    // Read again on each tab: glyphs may have been copied since.
    readGlyphClipboard().then((c) => { if (!cancelled) setClip(c ? { glyphs: c.glyphs, bases: c.bases ?? [] } : null); }, () => {});
    return () => { cancelled = true; };
  }, [tab]);

  const targets = scope === "selection" && selection.length ? selection : allNames;
  const plan = planRename(targets, { mode, find, replace, regex, suffix }, allNames);
  const rows = Object.entries(plan.renames);
  const problem = plan.invalid ?? plan.clash;
  const newOrder = asText === null ? order : asText.split(/[\s,]+/).filter(Boolean);
  const reordered = newOrder.join(" ") !== allNames.join(" ");

  const intoExisting = into === "same-name" || into === "selection";
  const everything = Object.keys(ALL).every((key) => key === "masterId" || bring[key as Part]) && !thisMaster;
  const nothing = intoExisting && Object.keys(ALL).every((key) => key === "masterId" || !bring[key as Part]);
  const needsSelection = into === "selection" || into === "components";
  const canPaste = !!clip && !nothing && (!needsSelection || selection.length > 0);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  const paste = () => canPaste && clip && run(() => (intoExisting && !everything
    ? onPaste("parts", into === "selection" ? selection : [], clip.glyphs, clip.bases, { ...bring, masterId: thisMaster ? masterId : null })
    : onPaste(into, into === "same-name" ? [] : selection, clip.glyphs, clip.bases)));

  const primary = {
    rename: { label: tn(rows.length, "Rename {n} glyph", "Rename {n} glyphs"), ready: rows.length > 0 && !plan.badRegex && !problem, go: () => run(() => onRename(plan.renames)) },
    order: { label: t("Save order"), ready: reordered, go: () => run(() => onReorder(newOrder)) },
    paste: { label: t("Paste"), ready: canPaste, go: paste },
  }[tab];

  /** Text and chips show the same order; text with a name missing or twice stays open. */
  function toggleText() {
    if (asText === null) return setAsText(order.join(" "));
    const names = new Set(newOrder);
    if (newOrder.length !== allNames.length || names.size !== allNames.length || !allNames.every((n) => names.has(n))) return setError(t("Every glyph has to be in the order once."));
    setError(null);
    setOrder(newOrder);
    setAsText(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (primary.ready) primary.go();
  }

  const clipNote = clip ? tn(clip.glyphs.length, "{n} glyph on the clipboard", "{n} glyphs on the clipboard") : t("The clipboard has no copied glyphs. Use Edit › Copy Glyphs first.");
  const bringRow = ([keys, label]: [Part[], string]) => (
    <label key={label} className="check-row">
      <input type="checkbox" checked={keys.every((k) => bring[k])} ref={(box) => { if (box) box.indeterminate = !box.checked && keys.some((k) => bring[k]); }} onChange={(e) => setBring({ ...bring, ...Object.fromEntries(keys.map((k) => [k, e.target.checked])) })} />
      <span>{t(label)}</span>
    </label>
  );
  const pasteControls = (
    <>
      <p className="k-caption muted">{clipNote}</p>
      <Segmented<Into> label={t("Paste Special")} value={into} onChange={setInto} options={[
        { value: "same-name", label: t("Same names") }, { value: "selection", label: t("Into selection") },
        { value: "add", label: t("As new") },
      ]} />
      {intoExisting && (
        <>
          <div className="organise-bring" role="group" aria-label={t("Bring")}>
            <span className="k-caption muted">{t("Bring")}</span>
            {BRING.map(bringRow)}
          </div>
          <Switch label={t("Only this master")} checked={thisMaster} onChange={setThisMaster} />
        </>
      )}
      <details className="organise-more">
        <summary className="k-label">{t("More")}{into === "components" && ` · ${t("As components")}`}</summary>
        <Switch label={t("As components")} checked={into === "components"} onChange={(on) => setInto(on ? "components" : "same-name")} />
        {intoExisting && (
          <fieldset className="organise-bring">
            <legend className="k-caption muted">{t("Bring")}</legend>
            {BRING_MORE.map(bringRow)}
          </fieldset>
        )}
      </details>
      {needsSelection && selection.length === 0 && <p className="k-caption muted">{t("Select glyphs in the Glyphs tab first.")}</p>}
    </>
  );

  return (
    <form ref={box} className="organise" onSubmit={submit} aria-labelledby="organise-title">
      <div className="organise-body">
        <header className="organise-head">
          <div>
            <h2 id="organise-title" className="k-subtitle">{t("Rename and organise")}</h2>
            <p className="k-caption muted">{tn(selection.length, "{n} glyph selected in the grid", "{n} glyphs selected in the grid")}</p>
          </div>
          <Segmented<OrganiseTab> label={t("Organise")} value={tab} onChange={(v) => { setTab(v); setError(null); }}
            options={[{ value: "rename", label: t("Rename") }, { value: "order", label: t("Order") }, { value: "paste", label: t("Copy and paste") }]} />
        </header>
        {error && <p className="notice notice-danger k-label" role="alert">{error}</p>}

        {tab === "rename" && (
          <>
            <Card title={t("Rename")}>
              <div className="organise-how">
                <span className="k-caption muted">{t("How")}</span>
                <Segmented<RenameMode> label={t("Rename method")} value={mode} onChange={setMode}
                  options={[{ value: "replace", label: t("Find and replace") }, { value: "add", label: t("Add an ending") }, { value: "remove", label: t("Remove an ending") }]} />
              </div>
              <div className="organise-fields">
                {mode === "replace" ? (
                  <>
                    <label className="field-inline"><span className="k-caption muted">{t("Find")}</span><input value={find} spellCheck={false} onChange={(e) => setFind(e.target.value)} /></label>
                    <label className="field-inline"><span className="k-caption muted">{t("Replace with")}</span><input value={replace} spellCheck={false} onChange={(e) => setReplace(e.target.value)} /></label>
                  </>
                ) : (
                  <label className="field-inline"><span className="k-caption muted">{t("Ending")}</span><input value={suffix} spellCheck={false} placeholder={EXAMPLE_ENDING} onChange={(e) => setSuffix(e.target.value)} /></label>
                )}
                <label className="field-inline">
                  <span className="k-caption muted">{t("Apply to")}</span>
                  <select value={selection.length ? scope : "all"} onChange={(e) => setScope(e.target.value as "selection" | "all")}>
                    {selection.length > 0 && <option value="selection">{tn(selection.length, "Selected ({n})", "Selected ({n})")}</option>}
                    <option value="all">{t("All glyphs")}</option>
                  </select>
                </label>
              </div>
              {mode === "replace" && <Switch label={t("Pattern search (regular expression)")} hint={regex ? t("capture groups work in the replacement ($1, $2)") : undefined} checked={regex} onChange={setRegex} />}
              <p className="k-caption muted">{t("Parts, kerning, linked spacing and features follow the new names.")}</p>
            </Card>
            {plan.badRegex && <p className="notice notice-danger k-label" role="alert">{t("That regular expression isn’t valid.")}</p>}
            {!plan.badRegex && problem && <p className="notice notice-danger k-label" role="alert">{t(problem.template, problem.params)}</p>}
            <table className="organise-table">
              <thead><tr><th>{t("Now")}</th><th aria-hidden="true" /><th>{t("After")}</th><th><span className="sr-only">{t("State")}</span></th></tr></thead>
              <tbody>
                {rows.slice(0, 100).map(([old, next]) => {
                  const state = plan.taken.has(next) ? t("Taken") : planRename([old], { mode, find, replace, regex, suffix }, [old]).invalid ? t("Not allowed") : t("Free");
                  return (
                    <tr key={old}>
                      <td dir="ltr">{old}</td>
                      <td aria-hidden="true">→</td>
                      <td dir="ltr" className="organise-new">{next}</td>
                      <td><span className={`list-state${state === t("Free") ? " is-drawn" : " is-bad"}`}>{state}</span></td>
                    </tr>
                  );
                })}
                {rows.length === 0 && <tr><td colSpan={4} className="muted">{t("No glyphs change.")}</td></tr>}
                {rows.length > 100 && <tr><td colSpan={4} className="muted">{tn(rows.length - 100, "+{n} more", "+{n} more")}</td></tr>}
              </tbody>
            </table>
            <div className="organise-cards">
              <Card title={t("Glyph order")} hint={t("Drag to reorder. The first glyph is always .notdef.")}>
                <p className="organise-first" dir="ltr">{allNames.slice(0, 5).map((n) => <span key={n} className="organise-chip">{n}</span>)}</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setTab("order"); setAsText(order.join(" ")); }}>{t("Edit as text")}</button>
              </Card>
              <Card title={t("Paste copied glyphs")}>
                {pasteControls}
                <button type="button" className="btn btn-secondary btn-sm" disabled={!canPaste || busy} onClick={paste}>{t("Paste")}</button>
              </Card>
            </div>
          </>
        )}

        {tab === "order" && (
          <Card title={t("Glyph order")} hint={t("Drag to reorder. The first glyph is always .notdef.")}
            actions={<button type="button" className="btn btn-secondary btn-sm" aria-pressed={asText !== null}
              onClick={toggleText}>{t("Edit as text")}</button>}>
            {asText === null ? (
              <ul className="organise-order" dir="ltr">
                {order.map((n) => (
                  <li key={n}>
                    <button type="button" className="organise-chip" draggable
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", n); setDrag(n); }} onDragEnd={() => setDrag(null)}
                      onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (drag) setOrder(moveBefore(order, drag, n)); setDrag(null); }}>{n}</button>
                  </li>
                ))}
              </ul>
            ) : (
              <textarea className="text-input organise-text" dir="ltr" aria-label={t("Glyph order")} spellCheck={false} value={asText} onChange={(e) => setAsText(e.target.value)} />
            )}
          </Card>
        )}

        {tab === "paste" && <Card title={t("Paste copied glyphs")}>{pasteControls}</Card>}
      </div>
      <footer className="dialog-footer">
        <span className="k-caption muted">{t("One step to undo.")}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !primary.ready}>{primary.label}</button>
      </footer>
    </form>
  );
}
