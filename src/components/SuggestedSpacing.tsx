// Space › Words: sidebearings suggested from n, o, H and O (SMO-541). Nothing changes
// until one is used.
import { useEffect, useState } from "react";
import { backend, type SpacingReport, type SpacingSuggestion } from "../lib/backend";
import { t } from "../lib/i18n";

interface Props {
  masterId: string;
  version: number;
  metrics: { ascender: number; descender: number };
  onUse: (list: SpacingSuggestion[]) => void;
}

const shown = (v: number) => String(Math.round(v)).replace("-", "−");

export function SuggestedSpacing({ masterId, version, metrics, onUse }: Props) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<SpacingReport | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  // Worked out again after every edit, so what is used is what is shown.
  useEffect(() => {
    if (!open) return;
    let live = true;
    backend.suggestSpacing(masterId).then(
      (report) => { if (live) { setFound(report); setFailed(null); } },
      (e) => { if (live) { setFound(null); setFailed(String(e)); } },
    );
    return () => { live = false; };
  }, [open, masterId, version]);
  const list = (found?.list ?? []).filter((s) => !dismissed.has(s.name));
  const notes = !found ? [] : found.monospaced ? [t("This font is monospaced, so nothing is suggested: it would break the even widths.")] : [
    found.noSmall && t("Draw n or o to get suggestions for small letters."),
    found.noCapitals && t("Draw H or O to get suggestions for capitals."),
    list.length === 0 && !found.noSmall && !found.noCapitals && t("No spacing to suggest."),
  ].filter((note): note is string => !!note);
  return (
    <section className="text-inspector-section spacing-offers">
      <h3 className="k-body-strong">{t("Suggested spacing")}</h3>
      <p className="k-caption muted">{t("Work out sidebearings for the rest from n, o, H and O.")}</p>
      {!open ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setDismissed(new Set()); setFound(null); setFailed(null); setOpen(true); }}>{t("Review suggestions")}</button> : (
        <>
          {failed && <p role="alert" className="k-caption">{failed}</p>}
          {notes.map((note) => <output key={note} className="k-caption muted">{note}</output>)}
          <ul>
            {list.map((s) => (
              <li key={s.name}>
                <svg viewBox={`0 ${-metrics.ascender} ${Math.max(1, s.width)} ${metrics.ascender - metrics.descender}`} aria-hidden="true"><path d={s.svg} transform="scale(1 -1)" /></svg>
                <span className="k-caption">
                  <bdi className="k-body-strong">{s.name}</bdi>
                  <bdi dir="ltr">{[s.newLsb !== s.lsb && `L ${shown(s.lsb)} → ${shown(s.newLsb)}`, s.newRsb !== s.rsb && `R ${shown(s.rsb)} → ${shown(s.newRsb)}`].filter(Boolean).join(" · ")}</bdi>
                </span>
                <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Use the spacing for {glyph}", { glyph: s.name })} onClick={() => onUse([s])}>{t("Use")}</button>
                <button type="button" className="btn btn-link" aria-label={t("Dismiss the spacing for {glyph}", { glyph: s.name })} onClick={() => setDismissed((d) => new Set(d).add(s.name))}>{t("Dismiss")}</button>
              </li>
            ))}
          </ul>
          <div className="row">
            {list.length > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onUse(list)}>{t("Use all {count}", { count: list.length })}</button>}
            <button type="button" className="btn btn-link" onClick={() => setOpen(false)}>{t("Close")}</button>
          </div>
        </>
      )}
    </section>
  );
}
