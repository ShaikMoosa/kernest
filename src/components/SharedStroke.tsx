// Glyphs › Shared shapes (SMO-541): one thickness for the upright stems or flat
// bars the selected glyphs share, with a before and after look first.
import { useEffect, useState } from "react";
import { backend, errorMessage, type DocStatus, type FontView, type StemReport, type Stroke } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  stroke: Stroke;
  font: FontView;
  names: string[];
  allMasters: boolean;
  onChanged: (status: DocStatus) => void;
}

export function SharedStroke({ stroke, font, names, allMasters, onChanged }: Props) {
  const [report, setReport] = useState<StemReport | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(false);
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
  const apply = async () => {
    if (!changed || busy) return;
    setBusy(true);
    try {
      const r = await backend.applyStems(stroke, pick, names, font.masterId, width, allMasters);
      // Stay on the bars just changed.
      if (stroke === "flat") setAsked({ chosen, width });
      setPreview(false);
      setText("");
      onChanged(r.status);
    } catch (e) {
      setProblem(translateMessage(errorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  if (!report) return problem ? <p className="notice notice-danger k-label" role="alert">{problem}</p> : null;
  const flat = stroke === "flat";
  const title = flat ? t("Flat bars") : t("Upright stems");
  if (!report.stems) return <p className="k-caption muted">{flat ? t("No flat bars in these glyphs.") : t("No upright stems in these glyphs.")}</p>;
  const { ascender, descender } = font.metrics;
  const height = ascender - descender;
  return (
    <div className="upright-stems">
      {report.choices.length > 1 && (
        <label className="field">
          <span className="field-label">{t("Which bars")}</span>
          <select className="select" value={report.current} onChange={(e) => { setText(""); setPreview(false); setAsked({ chosen, width: Number(e.target.value) }); }}>
            {report.choices.map((c) => (
              <option key={c.width} value={c.width}>{tn(c.bars, "{width} thick ({n} bar)", "{width} thick ({n} bars)", { width: Math.round(c.width) })}</option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">{title}</span>
        <input className="input" inputMode="decimal" value={text} placeholder={String(Math.round(report.current))}
          onChange={(e) => { setText(e.target.value); setProblem(null); }} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} />
      </label>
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
                <svg key={label} viewBox={`0 ${-ascender} ${Math.max(w, 1)} ${height}`} role="img" aria-label={`${g.name}: ${label}`}>
                  <path d={d} transform="scale(1,-1)" />
                </svg>
              ))}
              <bdi className="k-caption muted">{g.name}</bdi>
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={preview} disabled={!changed} onClick={() => setPreview((v) => !v)}>{t("Preview")}</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={!changed || busy} onClick={apply}>{tn(report.glyphs, "Apply to {n} glyph", "Apply to {n} glyphs")}</button>
      </div>
    </div>
  );
}
