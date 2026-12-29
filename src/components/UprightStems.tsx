// Glyphs › Upright stems (SMO-541): one thickness for the stems the selected
// glyphs share, with a before and after look first.
import { useEffect, useState } from "react";
import { backend, errorMessage, type DocStatus, type FontView, type StemReport } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  font: FontView;
  names: string[];
  allMasters: boolean;
  onChanged: (status: DocStatus) => void;
}

export function UprightStems({ font, names, allMasters, onChanged }: Props) {
  const [report, setReport] = useState<StemReport | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = names.join("\n");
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
    backend.stemPlan(chosen.split("\n"), font.masterId, wanted, allMasters).then(
      (next) => { if (!old) { setReport(next); setProblem(null); } },
      (e) => { if (!old) setProblem(translateMessage(errorMessage(e))); },
    );
    return () => { old = true; };
  }, [chosen, font, wanted, allMasters]);

  // Stems a little off the shared thickness can be evened up to it.
  const changed = width !== null && report !== null && (width !== report.thinnest || width !== report.thickest);
  const apply = async () => {
    if (!changed || busy) return;
    setBusy(true);
    try {
      const r = await backend.applyStems(names, font.masterId, width, allMasters);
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
  if (!report.stems) return <p className="k-caption muted">{t("No upright stems in these glyphs.")}</p>;
  const { ascender, descender } = font.metrics;
  const height = ascender - descender;
  return (
    <div className="upright-stems">
      <label className="field">
        <span className="field-label">{t("Upright stems")}</span>
        <input className="input" inputMode="decimal" value={text} placeholder={String(Math.round(report.current))}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} />
      </label>
      <p className="k-caption muted">{tn(report.stems, "{n} matching stem. Spacing stays.", "{n} matching stems move together. Spacing stays.")}</p>
      {report.unmatched.length > 0 && (
        <p className="k-caption muted" title={report.unmatched.join(" ")}>{tn(report.unmatched.length, "{n} glyph has no matching stem and stays as it is.", "{n} glyphs have no matching stem and stay as they are.")}</p>
      )}
      {unreadable && <p className="notice notice-danger k-label" role="alert">{translateMessage("Type a stem thickness between 1 and half the font's size.")}</p>}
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
