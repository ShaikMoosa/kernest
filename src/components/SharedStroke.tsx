// Glyphs › Shared shapes (SMO-541): one thickness for the upright stems or flat
// bars the selected glyphs share, with a before and after look first.
import { useEffect, useState } from "react";
import { backend, errorMessage, type DocStatus, type FontView, type StemReport, type Stroke, type StrokeChange } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  stroke: Stroke;
  font: FontView;
  names: string[];
  allMasters: boolean;
  onChanged: (status: DocStatus) => void;
}

function useStroke({ stroke, font, names, allMasters, onChanged }: Props, preview: boolean, setPreview: (on: boolean) => void) {
  const [report, setReport] = useState<StemReport | null>(null);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = names.join("\n");
  // The bar thickness asked for, for this selection only.
  const [asked, setAsked] = useState<{ chosen: string; width: number } | null>(null);
  const pick = asked?.chosen === chosen ? asked.width : null;
  // A decimal comma is how many people write it.
  const typed = text.trim().replace(",", ".");
  const width = typed === "" || !(Number(typed) > 0) || !Number.isFinite(Number(typed)) ? null : Number(typed);
  const unreadable = typed !== "" && width === null;
  // Preview waits for a pause in typing.
  const [wanted, setWanted] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setWanted(preview ? width : null), 250);
    return () => clearTimeout(timer);
  }, [preview, width]);

  // Read again when the selection, the master or the font itself changes.
  useEffect(() => {
    let old = false;
    backend.stemPlan(stroke, pick, chosen.split("\n"), font.masterId, wanted, allMasters).then(
      (next) => { if (!old) { setReport(next); setProblem(null); } },
      (e) => {
        if (old) return;
        setProblem(translateMessage(errorMessage(e)));
        // Don't leave the last thickness's preview under the message.
        setReport((r) => r && { ...r, previews: [] });
      },
    );
    return () => { old = true; };
  }, [stroke, pick, chosen, font, wanted, allMasters]);

  // Stems a little off the shared thickness can be evened up to it.
  const changed = width !== null && report !== null && (width !== report.thinnest || width !== report.thickest);
  const change: StrokeChange | null = changed ? { stroke, pick, width } : null;
  // Called once the change is in the font.
  const done = () => {
    // Stay on the bars just changed.
    if (stroke === "flat" && width !== null) setAsked({ chosen, width });
    setPreview(false);
    setText("");
  };
  const apply = async () => {
    if (!change || busy) return;
    setBusy(true);
    try {
      const r = await backend.applyStems([change], names, font.masterId, allMasters);
      done();
      onChanged(r.status);
    } catch (e) {
      setProblem(translateMessage(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const pickBars = (next: number) => { setText(""); setPreview(false); setAsked({ chosen, width: next }); };
  const type = (next: string) => { setText(next); setProblem(null); };
  return { report, problem, text, type, pickBars, unreadable, changed, busy, apply, change, done, fail: setProblem };
}

type Shared = ReturnType<typeof useStroke>;

/** The messages and before-and-after pictures of one stroke. */
function StrokeNotes({ stroke, font, s, preview }: { stroke: Stroke; font: FontView; s: Shared; preview: boolean }) {
  const { report, problem, unreadable } = s;
  const flat = stroke === "flat";
  const { ascender, descender } = font.metrics;
  const height = ascender - descender;
  if (!report) return problem ? <p className="notice notice-danger k-label" role="alert">{problem}</p> : null;
  if (!report.stems) return null;
  return (<>
    <p className="k-caption muted">{flat
      ? tn(report.stems, "{n} matching bar. Heights and spacing stay.", "{n} matching bars move together. Heights and spacing stay.")
      : tn(report.stems, "{n} matching stem. Spacing stays.", "{n} matching stems move together. Spacing stays.")}</p>
    {report.unmatched.length > 0 && (
      <p className="k-caption muted" title={report.unmatched.join(" ")}>{flat
        ? tn(report.unmatched.length, "{n} glyph has no matching bar and stays as it is.", "{n} glyphs have no matching bar and stay as they are.")
        : tn(report.unmatched.length, "{n} glyph has no matching stem and stays as it is.", "{n} glyphs have no matching stem and stay as they are.")}</p>
    )}
    {unreadable && <p className="notice notice-danger k-label" role="alert">{translateMessage("Type a thickness between 1 and half the font's size.")}</p>}
    {problem && <p className="notice notice-danger k-label" role="alert">{problem}</p>}
    {preview && report.previews.length > 0 && (
      <ul className="stem-previews" dir="ltr">
        {report.previews.map((g) => (
          <li key={g.name}>
            {([[t("Before"), g.before, g.beforeWidth], [t("After"), g.after, g.afterWidth]] as const).map(([label, d, w]) => (
              <svg key={label} viewBox={`0 ${-ascender} ${Math.max(w, 1)} ${height}`}>
                <title>{`${g.name}: ${label}`}</title>
                <path d={d} transform="scale(1,-1)" />
              </svg>
            ))}
            <bdi className="k-caption muted">{g.name}</bdi>
          </li>
        ))}
      </ul>
    )}
  </>);
}

function BarsChoice({ s }: { s: Shared }) {
  const { report } = s;
  if (!report || report.choices.length < 2) return null;
  return (
    <label className="field">
      <span className="field-label">{t("Which bars")}</span>
      <select className="select" value={report.current} onChange={(e) => s.pickBars(Number(e.target.value))}>
        {report.choices.map((c) => (
          <option key={c.width} value={c.width}>{tn(c.bars, "{width} thick ({n} bar)", "{width} thick ({n} bars)", { width: Math.round(c.width) })}</option>
        ))}
      </select>
    </label>
  );
}

const none = (stroke: Stroke) => (stroke === "flat" ? t("No flat bars in these glyphs.") : t("No upright stems in these glyphs."));
const titleOf = (stroke: Stroke) => (stroke === "flat" ? t("Flat bars") : t("Upright stems"));

export function SharedStroke(props: Props) {
  const [preview, setPreview] = useState(false);
  const s = useStroke(props, preview, setPreview);
  const { stroke, font } = props;
  const { report } = s;
  if (!report) return <StrokeNotes stroke={stroke} font={font} s={s} preview={preview} />;
  if (!report.stems) return <p className="k-caption muted">{none(stroke)}</p>;
  return (
    <div className="upright-stems">
      <BarsChoice s={s} />
      <label className="field">
        <span className="field-label">{titleOf(stroke)}</span>
        <input className="input" inputMode="decimal" value={s.text} placeholder={String(Math.round(report.current))}
          onChange={(e) => s.type(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") s.apply(); }} />
      </label>
      <StrokeNotes stroke={stroke} font={font} s={s} preview={preview} />
      <div className="row">
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={preview} disabled={!s.changed} onClick={() => setPreview((v) => !v)}>{t("Preview")}</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!s.changed || s.busy} onClick={s.apply}>{tn(report.glyphs, "Apply to {n} glyph", "Apply to {n} glyphs")}</button>
      </div>
    </div>
  );
}

/** Upright stems and flat bars as the Board draws them: a row each, one Preview and Apply. */
export function SharedShapes(props: Omit<Props, "stroke">) {
  const [preview, setPreview] = useState(false);
  const upright = useStroke({ ...props, stroke: "upright" }, preview, setPreview);
  const flat = useStroke({ ...props, stroke: "flat" }, preview, setPreview);
  const both = [["upright", upright], ["flat", flat]] as const;
  const changed = both.filter(([, s]) => s.changed);
  // A glyph with both a stem and a bar counts once.
  // Until something is typed, those that could change.
  const count = new Set((changed.length ? changed : both).flatMap(([, s]) => s.report?.names ?? [])).size;
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    if (!changed.length || busy) return;
    setBusy(true);
    try {
      const changes = changed.flatMap(([, s]) => s.change ?? []);
      const r = await backend.applyStems(changes, props.names, props.font.masterId, props.allMasters);
      for (const [, s] of changed) s.done();
      props.onChanged(r.status);
    } catch (e) {
      changed[0][1].fail(translateMessage(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="shared-shapes">
      {both.map(([stroke, s]) => {
        const { report } = s;
        if (!report) return <StrokeNotes key={stroke} stroke={stroke} font={props.font} s={s} preview={preview} />;
        if (!report.stems) return <p key={stroke} className="k-caption muted">{none(stroke)}</p>;
        return (
          <div key={stroke} className="shared-shape">
            <BarsChoice s={s} />
            <label className="shared-shape-row">
              <span>{titleOf(stroke)}</span>
              {s.changed && <s className="muted">{Math.round(report.current)}</s>}
              <input className="input" inputMode="decimal" value={s.text} placeholder={String(Math.round(report.current))}
                onChange={(e) => s.type(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} />
            </label>
            <StrokeNotes stroke={stroke} font={props.font} s={s} preview={preview} />
          </div>
        );
      })}
      <div className="row glyph-panel-flips">
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={preview} disabled={!changed.length} onClick={() => setPreview((v) => !v)}>{t("Preview")}</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!changed.length || busy} onClick={apply}>{t("Apply to {n}", { n: count })}</button>
      </div>
    </div>
  );
}
