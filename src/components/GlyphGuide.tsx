// Glyphs › Guide (SMO-541): h, m, u and r made from the parts of n, with a word
// to judge them in and the few things worth setting on n first.
import { useEffect, useState } from "react";
import { backend, errorMessage, type DocStatus, type FontView, type GuideReport } from "../lib/backend";
import { askUser } from "../lib/confirm";
import { t, translateMessage } from "../lib/i18n";

interface Props {
  font: FontView;
  onChanged?: (status: DocStatus) => void;
  onOpen: (name: string) => void;
  onAdd?: (name: string) => void;
  onSetMetric?: (glyph: string, metric: "lsb" | "rsb" | "width", value: number) => Promise<void>;
}

const HOW: Record<string, string> = { h: "Taller stem", m: "Arch twice", u: "Turned round", r: "Half arch" };
const WORD = "humour";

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

export function GlyphGuide({ font, onChanged, onOpen, onAdd, onSetMetric }: Props) {
  const [report, setReport] = useState<GuideReport | null>(null);
  const [stem, setStem] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const failed = (e: unknown) => setProblem(translateMessage(errorMessage(e)));

  // Read again when the master or the font itself changes.
  useEffect(() => {
    let old = false;
    backend.guideFromN(font.masterId).then(
      (next) => {
        if (old) return;
        setReport(next);
        setProblem(null);
        if (!font.glyphs.some((g) => g.name === next.nGlyph)) { setStem(null); return; }
        backend.stemPlan("upright", null, [next.nGlyph], font.masterId, null, false).then(
          (plan) => { if (!old) setStem(plan.stems ? plan.current : null); },
          () => { if (!old) setStem(null); },
        );
      },
      (e) => { if (!old) setProblem(translateMessage(errorMessage(e))); },
    );
    return () => { old = true; };
  }, [font]);

  const run = async (change: () => Promise<{ status: DocStatus }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const { status } = await change();
      setProblem(null);
      onChanged?.(status);
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const make = async ({ name, drawn, extraLayers }: GuideReport["letters"][number]) => {
    if (drawn && !(await askUser({
      title: t("Replace {name}?", { name }),
      message: extraLayers
        ? t("{name} already has a drawing. Making it from n replaces it in every master and removes its intermediate, alternate, smart and colour layers. You can undo this.", { name })
        : t("{name} already has a drawing. Making it from n replaces it in every master. You can undo this.", { name }),
      okLabel: t("Replace"),
      danger: true,
    }))) return;
    await run(() => backend.makeFromN([name]));
  };

  if (!report) return problem ? <p className="notice notice-danger k-label" role="alert">{problem}</p> : <div className="guide" />;
  const { ascender, descender } = font.metrics;
  const height = ascender - descender;
  const n = font.glyphs.find((g) => g.name === report.nGlyph);
  const blocked = report.problem !== null;
  // Make all leaves alone whatever is drawn already.
  const undrawn = report.letters.filter((l) => !l.drawn).map((l) => l.name);
  const drawing = (width: number) => `${width / 2 - height / 2} ${-ascender} ${Math.max(height, width)} ${height}`;

  let x = 0;
  const word = [...WORD].map((c, i) => {
    const glyph = c === "o" ? report.o : report.letters.find((l) => l.name === c);
    const at = x;
    x += glyph?.width || height * 0.5;
    return glyph?.svg ? <path key={i} d={glyph.svg} transform={`translate(${at} 0) scale(1,-1)`} /> : null;
  });

  return (
    <div className="guide">
      <div className="guide-main">
        <div className="guide-n">
          {report.n && (
            <svg viewBox={drawing(report.n.width)} role="img" aria-label="n">
              <path d={report.n.svg} transform="scale(1,-1)" />
              {[0, font.metrics.xHeight].map((y) => <line key={y} className="board-line" x1={-height} x2={height * 2} y1={-y} y2={-y} />)}
              {[0, report.n!.width].map((v) => <line key={v} className="board-line is-side" x1={v} x2={v} y1={-ascender} y2={-descender} />)}
            </svg>
          )}
          {report.problem && <p className="notice notice-danger k-label" role="alert">{translateMessage(report.problem)}</p>}
          {n ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(report.nGlyph)}>{t("Edit n")}</button>
            : onAdd && <button type="button" className="btn btn-primary btn-sm" onClick={() => onAdd("n")}>{t("Add n")}</button>}
        </div>
        <section className="guide-make" aria-label={t("Make from n")}>
          <header>
            <h3 className="k-subtitle">{t("Make from n")}</h3>
            <span className="k-caption muted">{t("Starts each letter from the parts of n. Adjust them after.")}</span>
            {undrawn.length > 0 && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || blocked} onClick={() => { run(() => backend.makeFromN(undrawn)); }}>
                {t("Make all {n}", { n: undrawn.length })}
              </button>
            )}
          </header>
          {problem && <p className="notice notice-danger k-label" role="alert">{problem}</p>}
          <ul className="guide-cards">
            {report.letters.map((l) => (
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
          <svg className="guide-word" viewBox={`0 ${-ascender} ${Math.max(x, 1)} ${height}`} role="img" aria-label={WORD}>{word}</svg>
          <span className="k-caption muted">{t("h, m, u and r are previews until you make them.")}</span>
        </section>
        <section>
          <h3 className="k-body-strong">{t("Shape")}</h3>
          <NumberField label={t("Stem thickness")} value={stem} onCommit={(v) => { run(() => backend.applyStems("upright", null, [report.nGlyph], font.masterId, v, false)); }} />
          <NumberField label={t("Letter width")} value={n && report.n ? n.width : null} onCommit={(v) => { run(() => backend.widenN(font.masterId, v)); }} />
        </section>
        {onSetMetric && (
          <section>
            <h3 className="k-body-strong">{t("Space around it")}</h3>
            <div className="row">
              {([["lsb", "Left"], ["rsb", "Right"]] as const).map(([metric, label]) => (
                <NumberField key={metric} label={t(label)} value={report.n ? n?.[metric] ?? null : null} onCommit={(v) => { onSetMetric(report.nGlyph, metric, v).catch(failed); }} />
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
