// Glyphs › Guide (SMO-541): a few letters drawn by hand, and the ones made from
// them, with a word to judge them in and the few things worth setting on the source.
import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type DocStatus, type FontView, type GuideLetter, type GuideReport } from "../lib/backend";
import { askUser } from "../lib/confirm";
import { listed, t, tn, translateMessage } from "../lib/i18n";
import { GuideSlider } from "./GuideSlider";

interface Props {
  font: FontView;
  onChanged?: (status: DocStatus) => void;
  onOpen: (name: string) => void;
  onAdd?: (name: string) => void;
  onSetMetric?: (glyph: string, metric: "lsb" | "rsb" | "width", value: number) => Promise<void>;
  /** Back to the grid with every glyph. */
  onClose: () => void;
  /** The editor of the source letter, and word of which letter it holds. */
  editor: (glyph: string) => React.ReactNode;
  onShown: (glyph: string | null) => void;
  /** The Grid, List, Board and Guide switch, which floats over the letter. */
  switcher: React.ReactNode;
  onHelp?: () => void;
}

const HOW: Record<string, string> = {
  h: "Taller stem", m: "Arch twice", u: "Turned round", r: "Half arch",
  b: "Stem up, left", d: "Stem up, right", p: "Stem down, left", q: "Stem down, right",
  I: "One stem", L: "Stem and foot", T: "Stem and bar", E: "Three arms", F: "Two arms",
};
// What each group shares with its source, and letters to judge it in.
const GROUP: Record<string, { same: string; word: string }> = {
  n: { same: "Same stem, same arch.", word: "humour" },
  o: { same: "Same round shape.", word: "obdpqo" },
  H: { same: "Same stem and bar.", word: "HEFE" },
};

// The letters that set the look of the rest.
const KEY_LETTERS = ["n", "o", "H", "O"];

/** A number kept as typed until Enter or leaving it; Esc puts it back. */
function NumberField({ label, value, onCommit }: { label: string; value: number | null; onCommit: (value: number) => void }) {
  const shown = value === null ? "" : String(Math.round(value));
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input key={shown} className="input" inputMode="decimal" defaultValue={shown} disabled={value === null} placeholder="—"
        onBlur={(e) => {
          const n = Number(e.currentTarget.value.trim().replace(",", "."));
          const changed = e.currentTarget.value.trim() !== "" && Number.isFinite(n) && n !== Number(shown);
          e.currentTarget.value = shown;
          if (changed) onCommit(n);
        }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = shown; e.currentTarget.blur(); } }} />
    </label>
  );
}

export function GlyphGuide({ font, onChanged, onOpen, onAdd, onSetMetric, onClose, editor, onShown, switcher, onHelp }: Props) {
  const [report, setReport] = useState<GuideReport | null>(null);
  // Kept, so coming back from drawing the source letter lands on its group.
  const [picked, setPicked] = useState(() => {
    const kept = localStorage.getItem("kernest.guideGroup");
    return kept && kept in GROUP ? kept : "n";
  });
  const [stem, setStem] = useState<{ glyph: string; width: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = (e: unknown) => setProblem(translateMessage(errorMessage(e)));
  const group = report?.groups.find((g) => g.source === picked);
  const sourceGlyph = group?.glyph;

  // Read again when the master or the font itself changes.
  useEffect(() => {
    let old = false;
    backend.guide(font.masterId).then(
      (next) => { if (!old) { setReport(next); setProblem(null); } },
      (e) => { if (!old) setProblem(translateMessage(errorMessage(e))); },
    );
    return () => { old = true; };
  }, [font]);

  useEffect(() => {
    let old = false;
    if (sourceGlyph && font.glyphs.some((g) => g.name === sourceGlyph)) {
      backend.stemPlan("upright", null, [sourceGlyph], font.masterId, null, false).then(
        (plan) => { if (!old) setStem(plan.stems ? { glyph: sourceGlyph, width: plan.current } : null); },
        () => { if (!old) setStem(null); },
      );
    }
    return () => { old = true; };
  }, [font, sourceGlyph]);

  const shown = sourceGlyph && font.glyphs.some((g) => g.name === sourceGlyph) ? sourceGlyph : null;
  useEffect(() => { onShown(shown); }, [shown, onShown]);
  useEffect(() => () => onShown(null), [onShown]);

  // Changes wait their turn, so a second step of a slider isn't lost.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const run = (change: () => Promise<{ status: DocStatus }>) => {
    waiting.current += 1;
    setBusy(true);
    const done = queue.current.then(async () => {
      try {
        const { status } = await change();
        setProblem(null);
        onChanged?.(status);
        return true;
      } catch (e) {
        failed(e);
        return false;
      } finally {
        waiting.current -= 1;
        if (waiting.current === 0) setBusy(false);
      }
    });
    queue.current = done;
    return done;
  };

  const make = async ({ name, drawn, extraLayers }: GuideLetter) => {
    if (drawn && !(await askUser({
      title: t("Replace {name}?", { name }),
      message: extraLayers
        ? t("{name} already has a drawing. Making it again replaces it in every master and removes its intermediate, alternate, smart and colour layers. You can undo this.", { name })
        : t("{name} already has a drawing. Making it again replaces it in every master. You can undo this.", { name }),
      okLabel: t("Replace"),
      danger: true,
    }))) return;
    await run(() => backend.makeLetters([name]));
  };

  if (!report || !group) return problem ? <p className="notice notice-danger k-label" role="alert">{problem}</p> : <div className="guide" />;
  const { ascender, descender } = font.metrics;
  const height = ascender - descender;
  const source = font.glyphs.find((g) => g.name === group.glyph);
  const blocked = group.problem !== null;
  // Make all leaves alone whatever is drawn already.
  const undrawn = group.letters.filter((l) => !l.drawn).map((l) => l.name);
  const drawing = (width: number) => `${width / 2 - height / 2} ${-ascender} ${Math.max(height, width)} ${height}`;
  // A letter's small box: its drawing, or its character while there is none.
  const box = (letter: string, outline: { svg: string; width: number } | null | undefined, source = false) => (
    <span key={letter} className={`guide-box${outline?.svg ? "" : " is-empty"}${source ? " is-source" : ""}`} data-letter={letter}>
      {outline?.svg ? <svg viewBox={drawing(outline.width)} aria-hidden="true"><path d={outline.svg} transform="scale(1,-1)" /></svg> : <bdi>{letter}</bdi>}
    </span>
  );
  const keys = KEY_LETTERS.map((letter) => {
    const g = font.glyphs.find((x) => x.character === letter) ?? font.glyphs.find((x) => x.name === letter);
    return { letter, outline: g?.svg ? { svg: g.svg, width: g.width } : null };
  });
  const known = new Map(report.groups.flatMap((g) => [
    [g.source, g.outline] as const,
    ...g.letters.map((l) => [l.name, l.svg ? l : null] as const),
  ]));
  let x = 0;
  const { word } = GROUP[group.source];
  const inWord = [...word].map((c, i) => {
    const glyph = known.get(c);
    const at = x;
    x += glyph?.width || height * 0.5;
    return glyph?.svg ? <path key={i} d={glyph.svg} transform={`translate(${at} 0) scale(1,-1)`} /> : null;
  });
  const title = t("Make from {name}", { name: group.source });
  const previews = group.letters.filter((l) => !l.drawn).map((l) => l.name);
  const o = font.glyphs.find((g) => g.name === report.groups.find((g) => g.source === "o")?.glyph);
  // The ranges of the drawing, for 1000 units per em.
  const em = font.unitsPerEm / 1000;
  const { xHeight } = font.metrics;
  const usable = group.outline && !blocked;

  return (
    <div className="guide"
      onPointerDownCapture={(e) => { const b = (e.target as Element).closest<HTMLElement>("button"); if (b) b.dataset.byMouse = ""; }}
      onBlurCapture={(e) => { delete (e.target as HTMLElement).dataset.byMouse; }}>
      <nav className="guide-list" aria-label={t("Build your font")}>
        <header>
          <h3 className="k-body-strong">{t("Build your font")}</h3>
          <p className="k-caption muted">{t("Draw a few letters. Reuse them for the rest.")}</p>
        </header>
        <div className="guide-steps">
          <div className="guide-group">
            <span className="row"><span className="k-body-strong">1. {t("Key letters")}</span><span className="k-caption muted">{t("{done} of {total}", { done: keys.filter((k) => k.outline).length, total: keys.length })}</span></span>
            <span className="k-caption muted">{t("These set the look of everything else.")}</span>
            <span className="guide-thumbs">{keys.map((k) => box(k.letter, k.outline))}</span>
          </div>
          {report.groups.map((g, i) => (
            <button key={g.source} type="button" className="guide-group" aria-current={g.source === group.source ? "step" : undefined} onClick={() => { setPicked(g.source); localStorage.setItem("kernest.guideGroup", g.source); setProblem(null); }}>
              <span className="row"><span className="k-body-strong">{i + 2}. {t("Made from {name}", { name: g.source })}</span><span className="k-caption muted">{t("{done} of {total}", { done: g.letters.filter((l) => l.drawn).length + (g.outline ? 1 : 0), total: g.letters.length + 1 })}</span></span>
              <span className="k-caption muted">{t(GROUP[g.source].same)}</span>
              <span className="guide-thumbs">{box(g.source, g.outline, g.source === group.source)}{g.letters.map((l) => box(l.name, l.drawn ? l : null))}</span>
            </button>
          ))}
        </div>
        <div className="guide-foot">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>{t("All glyphs")}</button>
          {onHelp && <button type="button" className="btn btn-link" onClick={onHelp}>? {t("Help and shortcuts")}</button>}
        </div>
      </nav>
      <div className="guide-main">
        <div className="guide-switch">{switcher}</div>
        <div className="guide-source">
          {group.problem && <p className="notice notice-danger k-label" role="alert">{translateMessage(group.problem)}</p>}
          {shown ? <div className="guide-editor">{editor(shown)}</div>
            : onAdd && <button type="button" className="btn btn-primary btn-sm" onClick={() => onAdd(group.source)}>{t("Add {name}", { name: group.source })}</button>}
        </div>
        <section className="guide-make" aria-label={title}>
          <header>
            <h3 className="k-subtitle">{title}</h3>
            <span className="k-caption muted">{t("Starts each letter from the parts of {name}. Adjust them after.", { name: group.source })}</span>
            {undrawn.length > 0 && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || blocked} onClick={() => { run(() => backend.makeLetters(undrawn)); }}>
                {t("Make all {n}", { n: undrawn.length })}
              </button>
            )}
          </header>
          {problem && <p className="notice notice-danger k-label" role="alert">{problem}</p>}
          <ul className="guide-cards">
            {group.letters.map((l) => (
              <li key={l.name} className="guide-card">
                <svg className={l.drawn ? undefined : "is-preview"} viewBox={drawing(l.width)} role="img" aria-label={l.drawn ? l.name : t("Preview of {name}", { name: l.name })}>
                  <path d={l.svg} transform="scale(1,-1)" />
                </svg>
                <div>
                  <bdi className="k-subtitle">{l.name}</bdi>
                  <span className="k-caption muted">{l.drawn ? t("Drawn") : t(HOW[l.name])}</span>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={l.drawn ? t("Make {name} again", { name: l.name }) : t("Make {name}", { name: l.name })}
                    disabled={busy || blocked} onClick={() => { make(l); }}>
                    {l.drawn ? t("Make again") : t("Make")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <aside className="guide-side" aria-label={t("Shape")}>
        <section>
          <h3 className="k-body-strong">{t("In a word")}</h3>
          <svg className="guide-word" viewBox={`0 ${-ascender} ${Math.max(x, 1)} ${height}`} role="img" aria-label={word}>{inWord}</svg>
          {previews.length > 0 && <span className="k-caption muted">{tn(previews.length, "{names} is a preview until you make it.", "{names} are previews until you make them.", { names: listed(previews) })}</span>}
        </section>
        {/* o has no upright stem to set. */}
        {group.source !== "o" && (
          <section>
            <h3 className="k-body-strong">{t("Shape")}</h3>
            <GuideSlider label={t("Stem thickness")} min={40 * em} max={180 * em} value={usable && stem && stem.glyph === group.glyph ? stem.width : null}
              onCommit={(v) => run(() => backend.applyStems([{ stroke: "upright", pick: null, width: v }], [group.glyph], font.masterId, false))} />
            {group.source === "n" && <>
              <GuideSlider label={t("Letter width")} min={400 * em} max={700 * em} value={usable && source ? source.width : null}
                onCommit={(v) => run(() => backend.widenN(font.masterId, v))} />
              <GuideSlider label={t("Arch height")} min={xHeight - 20 * em} max={xHeight + 40 * em} value={usable ? report.arch : null}
                onCommit={(v) => run(() => backend.setArch(font.masterId, v))} />
            </>}
          </section>
        )}
        {onSetMetric && (
          <section>
            <h3 className="k-body-strong">{t("Space around it")}</h3>
            <div className="row">
              {([["lsb", "Left"], ["rsb", "Right"]] as const).map(([metric, label]) => (
                <NumberField key={metric} label={t(label)} value={group.outline ? source?.[metric] ?? null : null} onCommit={(v) => { onSetMetric(group.glyph, metric, v).catch(failed); }} />
              ))}
            </div>
            {group.source === "n" && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !group.outline || typeof o?.lsb !== "number" || typeof o.rsb !== "number"}
                onClick={() => { run(() => backend.batchSetMetrics([group.glyph], font.masterId, { lsb: o!.lsb!, rsb: o!.rsb! }, false)); }}>{t("Match o")}</button>
            )}
          </section>
        )}
        <span className="spacer" />
        <div className="guide-all">
          <button type="button" className="btn btn-secondary" disabled={!source} onClick={() => onOpen(group.glyph)}>{t("Show all controls")}</button>
          <span className="k-caption muted">{t("Points, layers, anchors, groups and Advanced")}</span>
        </div>
      </aside>
    </div>
  );
}
