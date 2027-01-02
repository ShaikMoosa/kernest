import { useEffect, useRef, useState } from "react";
import { backend, type DocStatus, type MasterInfo, type Mismatch } from "../lib/backend";
import { t, tn } from "../lib/i18n";
import { mismatchDetail, mismatchHappens, mismatchTitle } from "../lib/mismatch";
import { pathsToSvg } from "../lib/outline";
import { ComparePanel } from "./ComparePanel";
import type { Section } from "./CompareDialog";
import { MastersSwitch, type MastersView } from "./MastersSwitch";

/** How many letters each list shows at once. */
const LISTED = 40;

/** A glyph as it looks in one master. */
function Thumb({ glyph, master, version }: { glyph: string; master: MasterInfo; version: number }) {
  const [drawn, setDrawn] = useState<{ d: string; width: number; top: number; bottom: number } | null>(null);
  useEffect(() => {
    let live = true;
    backend.glyphLayer(glyph, master.id).then((l) => {
      if (live) setDrawn({ d: pathsToSvg(l.paths) + l.componentSvg, width: l.width, top: l.metrics.ascender, bottom: l.metrics.descender });
    }, () => { if (live) setDrawn(null); });
    return () => { live = false; };
  }, [glyph, master.id, version]);
  if (!drawn) return <span className="compare-thumb" aria-hidden="true" />;
  const height = Math.max(drawn.top - drawn.bottom, 1);
  return (
    <svg className="compare-thumb" role="img" aria-label={`${glyph}, ${master.name}`} viewBox={`0 ${-drawn.top} ${Math.max(drawn.width, 1)} ${height}`}>
      <path d={drawn.d} transform="scale(1,-1)" />
    </svg>
  );
}

/**
 * Masters › Compare: every glyph whose masters don't match, the ones that can't be
 * blended apart from the ones that only look odd in between.
 */
export function MastersCompare({ masters, version, onSwitch, onOpen, onReport, onOtherFont, onChanged, onError }: {
  masters: MasterInfo[];
  version: number;
  onSwitch: (view: MastersView) => void;
  /** Opens a glyph in Masters › Edit, on a point when one is given. */
  onOpen: (glyph: string, point?: Mismatch["extra"]) => void;
  /** The report on two masters, opened at one kind of difference. */
  onReport: (a: string, b: string, only: Section) => void;
  /** File › Compare Fonts…: this font against a file. */
  onOtherFont: () => void;
  onChanged: (status: DocStatus) => Promise<unknown> | void;
  onError: (e: unknown) => void;
}) {
  const [found, setFound] = useState<Mismatch[] | null>(null);
  const [fixes, setFixes] = useState(0);
  const [busy, setBusy] = useState(false);
  /** The glyph the right panel shows, and the two masters compared there. */
  const [picked, setPicked] = useState<string | null>(null);
  const [chosen, setChosen] = useState<[string, string] | null>(null);
  const [counts, setCounts] = useState<{ spacing: number; kerning: number; details: number } | null>(null);
  /** The list last asked for on the left. */
  const [section, setSection] = useState<"blocked" | "odd">("blocked");
  const blocked = useRef<HTMLElement>(null);
  const odd = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    backend.mastersMatch().then((list) => { if (live) setFound(list); }, onError);
    return () => { live = false; };
  }, [version, fixes, onError]);

  const fix = async (run: () => Promise<DocStatus>) => {
    setBusy(true);
    try {
      await onChanged(await run());
      setFixes((n) => n + 1);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  const cant = found?.filter((m) => m.blocks) ?? [];
  const looks = found?.filter((m) => !m.blocks) ?? [];
  const safe = looks.filter((m) => m.fixable).length;
  const master = (id: string | undefined) => masters.find((m) => m.id === id);
  const first = master(chosen?.[0]) ?? masters[0];
  const second = master(chosen?.[1]) ?? masters[masters.length - 1];
  const pair: [MasterInfo, MasterInfo] = [first, second];
  const shown = picked ?? cant[0]?.glyph ?? looks[0]?.glyph;
  useEffect(() => {
    let live = true;
    if (first.id !== second.id) backend.compareCounts(first.id, second.id).then((c) => { if (live) setCounts(c); }, onError);
    return () => { live = false; };
  }, [first.id, second.id, version, fixes, onError]);
  const report = (only: Section, label: string, count: number | undefined, title: string) => (
    <button type="button" className="compare-jump" title={title} onClick={() => onReport(first.id, second.id, only)}>
      <span>{label}</span><span className="k-caption muted">{count ?? "…"}</span>
    </button>
  );
  // Picking the other side's master swaps them, so the two always differ.
  const choose = (side: 0 | 1, id: string) => {
    const next: [string, string] = [first.id, second.id];
    if (next[1 - side] === id) next[1 - side] = next[side];
    next[side] = id;
    setChosen(next);
  };
  const rest = (list: Mismatch[]) => list.length > LISTED && <p className="k-caption muted">{tn(list.length - LISTED, "{n} more glyph", "{n} more glyphs")}</p>;
  const jump = (to: typeof blocked, name: "blocked" | "odd", label: string, count: number) => (
    <button type="button" className="compare-jump" aria-pressed={section === name} onClick={() => { setSection(name); to.current?.scrollIntoView({ block: "start" }); }}>
      <span>{label}</span><span className="k-caption muted">{found ? count : "…"}</span>
    </button>
  );

  return (
    <div className="masters-compare">
      <nav className="compare-side" aria-label={t("What to show")}>
        <MastersSwitch value="compare" onChange={onSwitch} />
        <h3 className="k-label">{t("Compare")}</h3>
        <div className="compare-pickers">
          {([0, 1] as const).map((side) => [
            side === 1 && <span key="with" className="k-caption muted">{t("with")}</span>,
            <select key={side} className="select" aria-label={side === 0 ? t("First master") : t("Second master")} value={pair[side].id} onChange={(e) => choose(side, e.target.value)}>
              {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>,
          ])}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onOtherFont}>{t("Another font…")}</button>
        <h3 className="k-label">{t("Show")}</h3>
        {jump(blocked, "blocked", t("Can’t blend"), cant.length)}
        {jump(odd, "odd", t("Look odd"), looks.length)}
        {report("glyphs", t("Spacing"), counts?.spacing, t("Glyphs whose widths differ between these masters"))}
        {report("kerning", t("Kerning"), counts?.kerning, t("Kerning pairs that differ between these masters"))}
        {report("masters", t("Font details"), counts?.details, t("Master metrics that differ"))}
        <button type="button" className="compare-jump" disabled title={t("Features belong to the whole font. Compare another font to see differences.")}>
          <span>{t("Features")}</span><span className="k-caption muted">0</span>
        </button>
      </nav>
      <div className="compare-main" aria-busy={!found || busy}>
        <header className="compare-head">
          <div>
            <h2 className="k-title" role="status">{!found ? t("Checking the masters…") : cant.length ? tn(cant.length, "{n} letter can’t blend", "{n} letters can’t blend") : t("Every letter can blend")}</h2>
            {cant.length > 0 && <p className="muted">{t("Fix these before exporting a variable font")}</p>}
          </div>
          <button type="button" className="btn btn-primary" disabled={!safe || busy} onClick={() => fix(async () => (await backend.fixAllInterpolation()).status)}>{t("Fix what’s safe")}</button>
        </header>
        <section ref={blocked} aria-label={t("Can’t blend")}>
          <ul className="compare-cards">
            {cant.slice(0, LISTED).map((m) => (
              <li key={m.glyph} className={`compare-card${shown === m.glyph ? " is-current" : ""}`}>
                <div className="compare-card-top">
                  <Thumb glyph={m.glyph} master={first} version={version * 1000 + fixes} />
                  <span className="muted" aria-hidden="true">→</span>
                  <Thumb glyph={m.glyph} master={second} version={version * 1000 + fixes} />
                  <div>
                    <button type="button" className="compare-pick" aria-pressed={shown === m.glyph} aria-label={`${m.glyph}: ${mismatchTitle(m)}`} onClick={() => setPicked(m.glyph)}>{mismatchTitle(m)}</button>
                    <p className="muted">{mismatchDetail(m)}</p>
                  </div>
                </div>
                <div className="compare-actions">
                  {m.orderable && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} aria-label={t("Match the order of {name}", { name: m.glyph })} onClick={() => { setPicked(m.glyph); fix(async () => (await backend.matchShapeOrder(m.glyph)).status); }}>{t("Match the order")}</button>}
                  {m.extra && <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Show the point in {name}", { name: m.glyph })} onClick={() => onOpen(m.glyph, m.extra)}>{t("Show the point")}</button>}
                  <button type="button" className="btn btn-link btn-sm" aria-label={t("Open {name}", { name: m.glyph })} onClick={() => onOpen(m.glyph)}>{t("Open both")}</button>
                </div>
              </li>
            ))}
          </ul>
          {rest(cant)}
        </section>
        <section ref={odd} aria-label={t("Look odd in between")}>
          {looks.length > 0 && <>
            <h3 className="k-label">{t("Look odd in between")}</h3>
            <table className="fi-table compare-table">
              <thead><tr><th /><th>{t("Letter")}</th><th>{t("What happens")}</th><th>{t("Fix")}</th></tr></thead>
              <tbody>
                {looks.slice(0, LISTED).map((m) => (
                  <tr key={m.glyph}>
                    <td><Thumb glyph={m.glyph} master={first} version={version * 1000 + fixes} /></td>
                    <td><button type="button" className="compare-pick" aria-pressed={shown === m.glyph} onClick={() => setPicked(m.glyph)}><bdi>{m.glyph}</bdi></button></td>
                    <td>{mismatchHappens(m)}</td>
                    <td className="compare-actions">
                      {m.fixable
                        ? <button type="button" className="btn btn-secondary btn-sm" disabled={busy} aria-label={t("Fix {name}", { name: m.glyph })} onClick={() => fix(async () => (await backend.fixInterpolation(m.glyph)).status)}>{m.kind === "start" ? t("Move start point") : t("Fix")}</button>
                        : m.kind === "kink"
                          ? <button type="button" className="btn btn-secondary btn-sm" disabled={busy} aria-label={t("Line up handles in {name}", { name: m.glyph })} onClick={() => fix(async () => (await backend.lineUpHandles(m.glyph)).status)}>{t("Line up handles")}</button>
                          : <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Open {name}", { name: m.glyph })} onClick={() => onOpen(m.glyph)}>{t("Open both")}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>}
          {rest(looks)}
        </section>
      </div>
      {shown && masters.length > 1 && (
        <ComparePanel key={shown} glyph={shown} pair={pair} version={version * 1000 + fixes} blocks={cant.some((m) => m.glyph === shown)} busy={busy} onError={onError}
          onCopy={(from, to) => { setPicked(shown); fix(() => backend.copyMasterShapes(shown, from.id, to.id)); }} />
      )}
    </div>
  );
}
