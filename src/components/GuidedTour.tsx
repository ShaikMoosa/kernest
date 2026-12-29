import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { errorMessage, type Milestone, type Onboarding } from "../lib/backend";
import { t } from "../lib/i18n";
import { useNewLayout } from "../lib/mode";

const STEPS = [
  { title: "Double-click a glyph to start drawing", text: "Every glyph lives in the Glyphs tab. Open a glyph to work on its outline.", target: '.glyph-cell[data-glyph="A"], .glyph-cell[data-glyph="n"], .glyph-cell, .glyph-list-row, .board-card[data-glyph="A"], .board-card[data-glyph="n"], .board-card', view: "Glyphs" },
  { title: "Draw your first glyph", text: "Choose the Rectangle or Pen tool and draw on the canvas. In the sample font, A and V have a shape behind them to trace.", target: ".tab-panel:not([hidden]) .editor .edit-toolbar", view: "Editing" },
  { title: "Check spacing in real words", text: "Type a word, click a letter and change its spacing on the right. In the sample font, try HIT: the I sits too far from the T.", target: ".tab-panel:not([hidden]) .textview .text-input", view: "Text" },
  { title: "Kern a pair", text: "Enter two glyph names, such as A and V, and a kerning value. Add the pair to see it in text.", target: ".tab-panel:not([hidden]) .kern-table .add-row", view: "Kerning" },
  { title: "Add an instance and preview it", text: "Set up a named instance in Font settings. Then choose it under Options › Show at in the Text tab.", target: ".tab-panel:not([hidden]) #fi-instances", view: "Instances" },
  { title: "Export your first font", text: "Choose a format and destination, then export. Check font reports any problems in the exported files.", target: ".export-dialog .dialog-footer", view: "Export" },
];
const CHECKLIST: { id: Milestone; label: string; step: number }[] = [
  { id: "created", label: "Create or open a font", step: 0 },
  { id: "drawn", label: "Draw your first glyph", step: 1 },
  { id: "spaced", label: "Space glyphs in the Text tab", step: 2 },
  { id: "kerned", label: "Kern a pair", step: 3 },
  { id: "instance", label: "Add an instance and preview it", step: 4 },
  { id: "exported", label: "Export your font", step: 5 },
];
/** The same six steps in the new layout, named after its workspaces and pointing at its
 *  screens (SMO-542). The milestones are shared, so progress carries across. */
const NEW_STEPS: typeof STEPS = [
  { title: "Open a letter", text: "Glyphs shows every letter in your font. Double-click one and you are in Draw.", target: STEPS[0].target, view: "Glyphs" },
  { title: "Draw it", text: "The tools float at the bottom of the canvas, and the panel on the right shows what you have selected. In the sample font, A and V have a shape behind them to trace.", target: STEPS[1].target, view: "Draw" },
  { title: "Space a word", text: "In Space › Words, type a word and click a letter: its spacing is on the right. In the sample font, try HIT: the I sits too far from the T.", target: STEPS[2].target, view: "Space|workspace" },
  { title: "Kern a pair", text: "In Space › Pairs, press Pair and enter two letters, such as A and V, and a value.", target: ".tab-panel:not([hidden]) .pairs-head .btn-primary", view: "Space|workspace" },
  { title: "Add a style and preview it", text: "Font › Styles lists the fonts people will choose from. Add one, then pick it in Preview. Styles need a second weight: with one, as in the sample font, press Next.", target: ".tab-panel:not([hidden]) .fs-page .fi-head", view: "Font" },
  { title: "Export your first font", text: "Export, in the top bar, checks the font and then makes files you can install.", target: ".tab-panel:not([hidden]) .export-screen .btn-primary", view: "Export" },
];
const NEW_LABELS: Partial<Record<Milestone, string>> = {
  spaced: "Space letters in Words",
  instance: "Add a style and preview it",
};
interface Box { left: number; top: number; width: number; height: number }

/** The checklist item whose action finishes each tour step; step 0 is done once a
 *  glyph is open. */
const DONE_BY: (Milestone | null)[] = [null, "drawn", "spaced", "kerned", "instance", "exported"];

/** How long "Show me" keeps its target outlined. */
const SHOWN_FOR = 3500;

/** Puts the keyboard in the panel as it opens, so Esc closes it (a stable ref). */
const focusOnOpen = (el: HTMLButtonElement | null) => el?.focus();

/** One guide (SMO-514): a chip in the top bar, which covers nothing, and the checklist
 *  with the current step behind it. Steps move on when the person does the action. */
export function GuidedTour({ onboarding, onChange, onNavigate, editing }: { onboarding: Onboarding; onChange: (next: Onboarding) => Promise<void>; onNavigate: (step: number) => void; editing: boolean }) {
  const current = onboarding.tourStep;
  const newLayout = useNewLayout();
  const steps = newLayout ? NEW_STEPS : STEPS;
  const step = steps[current];
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = current === 0 ? editing : onboarding.completed.includes(DONE_BY[current]!);
  const advance = useEffectEvent(() => {
    if (current < 5) onChange({ ...onboarding, tourStep: current + 1 }).catch((e) => setError(errorMessage(e)));
  });
  // Only an action done while this step is up moves it on, not one done long ago.
  const before = useRef({ step: current, done });
  useEffect(() => {
    if (before.current.step === current && !before.current.done && done) advance();
    before.current = { step: current, done };
  }, [current, done]);

  useEffect(() => {
    if (!box) return;
    const timer = window.setTimeout(() => setBox(null), SHOWN_FOR);
    return () => window.clearTimeout(timer);
  }, [box]);

  const show = (index: number) => {
    setOpen(false);
    // The first step points at a glyph, which Glyphs' Guide doesn't show. Elsewhere
    // Glyphs isn't loaded, so change the view it will open in too.
    if (index === 0) {
      if (localStorage.getItem("kernest.fontViewMode") === "guide") localStorage.setItem("kernest.fontViewMode", "grid");
      window.dispatchEvent(new CustomEvent("kernest:fontview", { detail: "show-glyphs" }));
    }
    onNavigate(index);
    onChange({ ...onboarding, tourStep: index }).catch((e) => setError(errorMessage(e)));
    // Once the view it points at has had time to open.
    window.setTimeout(() => {
      // The first selector that matches wins: a plain selector list would take
      // whichever comes first on the page.
      const found = steps[index].target.split(", ").map((s) => document.querySelector(s)).find(Boolean);
      const r = found?.getBoundingClientRect();
      if (r && r.width > 0) setBox({ left: r.left, top: r.top, width: r.width, height: r.height });
    }, 400);
  };
  const go = async (next: number) => {
    setBusy(true); setError(null);
    try { await onChange({ ...onboarding, tourStep: next }); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const finish = async () => {
    setBusy(true);
    try { await onChange({ ...onboarding, tourEnabled: false }); }
    catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  const count = onboarding.completed.length;
  return <>
    <button type="button" className="tour-chip" aria-haspopup="dialog" aria-expanded={open} title={t(step.title)} onClick={() => setOpen(true)}>
      <span className="tour-chip-name">{t("Getting started")} · </span>{t("{n} of 6", { n: count })}
    </button>
    {box && <div className="tour-layer" aria-hidden="true"><div className="tour-focus" style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8 }} /></div>}
    {open && createPortal(
      <div className="scrim" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
        <dialog open className="dialog tour-panel" aria-labelledby="checklist-title" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
          <header className="dialog-header">
            <h2 id="checklist-title" className="k-subtitle">{t("Getting started")} · {t("{n} of 6", { n: count })}</h2>
            <button type="button" ref={focusOnOpen} className="icon-btn" aria-label={t("Close")} onClick={() => setOpen(false)}><CloseIcon /></button>
          </header>
          <div className="dialog-body">
            <progress max={6} value={count} aria-label={t("Getting-started progress")} />
            <ul className="tour-list">{CHECKLIST.map((item) => {
              const ok = onboarding.completed.includes(item.id);
              return <li key={item.id} className={ok ? "is-complete" : ""}><span className="checklist-mark"><span className="sr-only">{ok ? t("Completed") : t("Not completed")}</span>{ok && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m5 12 4 4L19 6" /></svg>}</span><span>{t((newLayout && NEW_LABELS[item.id]) || item.label)}</span>{!ok && <button type="button" className="btn btn-link" onClick={() => show(item.step)}>{t("Show me")}</button>}</li>;
            })}</ul>
            <section className="tour-step" aria-labelledby="tour-title">
              <p className="k-caption muted">{t("Step {step} of 6 · {view}", { step: current + 1, view: t(step.view) })}</p>
              <h3 id="tour-title" className="k-body-strong">{t(step.title)}</h3>
              <p className="k-body">{t(step.text)}</p>
              {error && <p role="alert" className="notice notice-danger">{error}</p>}
              <div className="row">
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={finish}>{t("End tour")}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => show(current)}>{t("Show me")}</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => (current === 5 ? finish() : go(current + 1))}>{current === 5 ? t("Finish tour") : t("Next")}</button>
              </div>
            </section>
          </div>
        </dialog>
      </div>,
      document.body,
    )}
  </>;
}
