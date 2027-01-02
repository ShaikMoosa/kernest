import { useEffect, useRef, useState } from "react";
import { backend, type LayerView, type Mismatch } from "../../lib/backend";
import { t, tn } from "../../lib/i18n";
import { mismatchShort } from "../../lib/mismatch";
import { dropMouseFocus } from "./shared";

/** How many other glyphs are listed at once. */
const LISTED = 12;

/** `list` with one glyph's newer answer in place of what it had. */
const replaced = (list: Mismatch[], glyph: string, one: Mismatch[]) => [...one, ...list.filter((m) => m.glyph !== glyph)];

/**
 * Masters › "Do the masters match?": the glyph being edited, then the others whose
 * masters don't line up, each with what can be done about it.
 */
export function MastersMatch({ active, edited, version, onFix, onShow, onError }: {
  /** False while another tab is in front; the whole font is checked again on return. */
  active: boolean;
  /** The layer on the canvas: each change to it may change its glyph's answer. */
  edited: LayerView;
  version: number;
  onFix: (glyph: string, kind: Mismatch["kind"]) => Promise<void>;
  onShow?: (glyph: string) => void;
  onError: (e: unknown) => void;
}) {
  const [found, setFound] = useState<Mismatch[] | null>(null);
  const [fixes, setFixes] = useState(0);
  /** Answers for single glyphs since the whole font was last asked about: they're newer. */
  const since = useRef(new Map<string, Mismatch[]>());
  // The whole font, on opening and after changes made elsewhere.
  useEffect(() => {
    if (!active) return;
    let live = true;
    since.current = new Map();
    backend.mastersMatch().then((list) => {
      if (live) setFound([...since.current].reduce((all, [glyph, one]) => replaced(all, glyph, one), list));
    }, onError);
    return () => { live = false; };
  }, [active, version, fixes, onError]);
  // After an edit, its glyph alone, which stays quick in a large font.
  useEffect(() => {
    let live = true;
    const glyph = edited.glyph;
    backend.mastersMatch(glyph).then((one) => {
      if (!live) return;
      since.current.set(glyph, one);
      setFound((list) => list && replaced(list, glyph, one));
    }, onError);
    return () => { live = false; };
  }, [edited, onError]);

  if (!found) return null;
  const mine = found.find((m) => m.glyph === edited.glyph);
  const others = found.filter((m) => m !== mine);
  const row = (m: Mismatch) => (
    <li key={m.glyph} className="match-row">
      <span className="match-mark is-bad" aria-hidden="true">!</span>
      <span className="match-text"><bdi>{m.glyph}</bdi>: {mismatchShort(m)}</span>
      {m.fixable || m.kind === "kink"
        ? <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Fix {name}", { name: m.glyph })} onClick={(e) => { dropMouseFocus(e); onFix(m.glyph, m.kind).then(() => setFixes((n) => n + 1), onError); }}>{t("Fix")}</button>
        : m.glyph !== edited.glyph && onShow && <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Show {name}", { name: m.glyph })} onClick={(e) => { dropMouseFocus(e); onShow(m.glyph); }}>{t("Show")}</button>}
    </li>
  );
  return (
    <section className="inspector-section masters-section">
      <header className="masters-section-head">
        <h3 className="inspector-title">{t("Do the masters match?")}</h3>
        <span className="k-caption muted">{found.length ? tn(found.length, "{n} to fix", "{n} to fix") : t("All match")}</span>
      </header>
      <ul className="match-list">
        {mine ? row(mine) : (
          <li className="match-row">
            <span className="match-mark is-ok" aria-hidden="true">✓</span>
            <span className="match-text"><bdi>{edited.glyph}</bdi>: {t("same points and order")}</span>
          </li>
        )}
        {others.slice(0, LISTED).map(row)}
      </ul>
      {others.length > LISTED && <p className="k-caption muted">{tn(others.length - LISTED, "{n} more glyph", "{n} more glyphs")}</p>}
    </section>
  );
}
