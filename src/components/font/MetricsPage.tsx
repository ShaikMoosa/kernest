// The "Heights and lines" page (SMO-537).
import { useContext, useEffect, useState } from "react";
import { askUser } from "../../lib/confirm";
import { backend, type FontInfo, type GlyphSummary, type MasterView, type Metrics, type Stem } from "../../lib/backend";
import { FieldError, LINE_SPACING, num } from "../../lib/fontFields";
import { lineHeight, measuredStems, overshootOf, withOvershoot } from "../../lib/heights";
import { t } from "../../lib/i18n";
import { Segmented } from "../ui/Segmented";
import { Docked, FontHead } from "./FontPage";
import { Field, type Apply } from "./fields";
import { HeightsCanvas, type HeightLine } from "./HeightsCanvas";

const HEIGHTS = [
  { key: "ascender", label: "Ascender" },
  { key: "capHeight", label: "Cap height" },
  { key: "xHeight", label: "x-height" },
  { key: "descender", label: "Descender" },
] as const;
/** Line spacing proper; the underline has its own place. */
const SPACING = LINE_SPACING.filter((s) => !s.key.startsWith("underline"));
const UNDERLINE = LINE_SPACING.filter((s) => s.key.startsWith("underline"));
/** A capital, an ascender and an x-height letter. */
const LETTERS = ["H", "h", "n"];
/** What the line spacing sample writes with. */
const SAMPLED = [...LETTERS, "u"];

export function MetricsPage({ info, apply, version, together, onTogether, onMore, searching }: {
  info: FontInfo;
  apply: Apply;
  version: number;
  /** A height typed or dragged here changes every master. */
  together: boolean;
  onTogether: (on: boolean) => void;
  /** Opens the page with zones, stems and the rest of a master. */
  onMore: () => void;
  /** A setting is being searched for, so nothing stays folded away. */
  searching: boolean;
}) {
  const onError = useContext(FieldError);
  const [picked, setPicked] = useState(info.defaultMasterId);
  const m: MasterView = info.masters.find((x) => x.id === picked) ?? info.masters[0];
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  useEffect(() => {
    let live = true;
    backend.fontView(m.id).then((v) => {
      if (live) setGlyphs(SAMPLED.flatMap((c) => v.glyphs.find((g) => g.character === c && g.svg) ?? []));
    }, () => { if (live) setGlyphs([]); });
    return () => { live = false; };
  }, [m.id, version]);

  const spaced = SPACING.filter((s) => m.vertical?.[s.key] != null);
  const [byHand, setByHand] = useState(false);
  const hand = byHand || spaced.length > 0;
  const [expert, setExpert] = useState(false);
  const [scaling, setScaling] = useState(false);
  const named = info.namedMetrics ?? [];

  const setHeight = (key: keyof Metrics, value: number) => (together
    ? apply(() => backend.setMetricEverywhere(key, value))
    : apply(() => backend.updateMaster(m.id, m.name, m.location, { ...m.metrics, [key]: value })));
  const setSpacing = (patch: MasterView["vertical"]) => apply(() => backend.setVerticalMetrics(m.id, { ...m.vertical, ...patch }));
  const spacingMode = async (mode: "auto" | "hand") => {
    // The numbers are typed under Expert, so it opens for them.
    if (mode === "hand") { setByHand(true); setExpert(true); return; }
    if (spaced.length && !(await askUser({
      title: t("Work out line spacing automatically?"),
      message: t("These numbers are cleared: {values}. You can undo this.", { values: spaced.map((s) => `${t(s.label)} ${m.vertical![s.key]}`).join(", ") }),
      okLabel: t("Clear"),
      danger: true,
    }))) return;
    setByHand(false);
    if (spaced.length) setSpacing(Object.fromEntries(spaced.map((s) => [s.key, null])));
  };

  const lines: HeightLine[] = [
    ...HEIGHTS.map((h) => ({ key: h.key, label: t(h.label), value: m.metrics[h.key], ...(h.key === "descender" ? { max: 0 } : { min: 0 }) })),
    { key: "baseline", label: t("Baseline"), value: 0, fixed: true },
    ...named.flatMap((n, i) => (n.values[m.id] ? [{ key: `named:${i}`, label: n.name, value: n.values[m.id].position }] : [])),
  ];
  const drop = (key: string, value: number) => {
    if (!key.startsWith("named:")) return setHeight(key as keyof Metrics, value);
    const at = Number(key.slice("named:".length));
    return apply(() => backend.setNamedMetrics(named.map((n, i) => (i === at ? { ...n, values: { ...n.values, [m.id]: { ...n.values[m.id], position: value } } } : n))));
  };

  // The panel's two stems are the first upright and the first flat one.
  const upright = m.stems.findIndex((s) => !s.horizontal);
  const flat = m.stems.findIndex((s) => s.horizontal);
  const withStem = (stems: Stem[], horizontal: boolean, value: number) => {
    const at = stems.findIndex((s) => s.horizontal === horizontal);
    return at < 0
      ? [...stems, { name: horizontal ? "Flat" : "Upright", horizontal, value }]
      : stems.map((s, i) => (i === at ? { ...s, value } : s));
  };
  const saveStems = (stems: Stem[]) => apply(() => backend.setStems(m.id, stems));
  const typeStem = (horizontal: boolean, label: string) => (v: string) => {
    const value = num(v);
    if (!(value > 0)) { onError(t("{name}: enter a number.", { name: label })); return false; }
    return saveStems(withStem(m.stems, horizontal, value));
  };
  const measurable = ["H", "n"].map((c) => glyphs.find((g) => g.character === c));
  const measure = async () => {
    const [h, n] = await Promise.all(measurable.map((g) => backend.glyphLayer(g!.name, m.id).then((l) => l.paths)));
    const found = measuredStems(h, n);
    if (found.upright === null && found.flat === null) return onError(t("Nothing to measure in H and n."));
    let next = m.stems;
    if (found.upright !== null) next = withStem(next, false, found.upright);
    if (found.flat !== null) next = withStem(next, true, found.flat);
    return saveStems(next);
  };
  const others = m.stems.map((s, i) => ({ s, i })).filter(({ i }) => i !== upright && i !== flat);

  const spacingField = ({ key, label }: (typeof LINE_SPACING)[number]) => (
    <label key={key} className="info-field"><span className="k-caption muted">{t(label)}</span>
      <Field label={`${m.name} ${t(label)}`} value={m.vertical?.[key] ?? ""} placeholder={t("auto")} width="100%"
        onCommit={(v) => setSpacing({ [key]: v.trim() === "" ? null : num(v) })} />
    </label>
  );
  /** One number of the panel, with its name inside the box. */
  const chip = (label: string, value: string | number, onCommit: (v: string) => unknown, unit = "") => (
    <label className="fp-field" key={label}><span className="k-caption muted">{label}</span>
      <Field label={label} value={value} width="100%" onCommit={onCommit} />
      {unit && <span className="k-caption muted" aria-hidden="true">{unit}</span>}
    </label>
  );
  const ratio = lineHeight(info.unitsPerEm, m.metrics, m.vertical);
  const letters = (text: string) => [...text].flatMap((c) => glyphs.find((g) => g.character === c) ?? []);
  const line = (text: string) => (
    <svg className="fm-sample" viewBox={`0 ${-m.metrics.ascender} ${Math.max(1, letters(text).reduce((sum, g) => sum + g.width, 0))} ${m.metrics.ascender - m.metrics.descender}`} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
      {letters(text).map((g, i, all) => <path key={i} d={g.svg} transform={`translate(${all.slice(0, i).reduce((sum, x) => sum + x.width, 0)} 0) scale(1 -1)`} />)}
    </svg>
  );

  return (
    <div className="fm-page">
      <FontHead id="fm-title" group="lines" title={t("Heights and lines")} subtitle={t("Drag a line, or type a number")}>
        <label className="fm-pick"><span className="k-caption muted">{t("Master")}</span>
          <select className="select" value={m.id} onChange={(e) => setPicked(e.target.value)}>
            {info.masters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
      </FontHead>
      <section className="fi-section" data-group="lines" aria-labelledby="fm-title">
        <HeightsCanvas key={m.id} lines={lines} glyphs={glyphs.filter((g) => LETTERS.includes(g.character ?? ""))} onCommit={drop} />
      </section>
      <div className="fm-cards">
        <section className="fi-section" data-group="lines" aria-labelledby="fm-spacing">
          <h3 id="fm-spacing" className="k-subtitle">{t("Line spacing")}</h3>
          <Segmented label={t("Line spacing")} value={hand ? "hand" : "auto"} onChange={spacingMode}
            options={[{ value: "auto", label: t("Automatic") }, { value: "hand", label: t("By hand") }]} />
          <p className="k-caption muted">{hand ? t("The numbers are under Expert.") : t("Works out the same height for Windows, Mac and the web.")}</p>
          <div className="fm-lines" dir="ltr">
            <div>{line("Hn")}</div>
            <div>{line("hu")}</div>
            <span className="k-caption muted">{t("{n} × size", { n: ratio })}</span>
          </div>
        </section>
        <section className="fi-section" data-group="lines" aria-labelledby="fm-overshoot">
          <h3 id="fm-overshoot" className="k-subtitle">{t("Round letters overshoot")}</h3>
          <Overshoot key={m.id} value={overshootOf(m.alignmentZones, m.metrics)}
            onCommit={(n) => apply(() => backend.setAlignmentZones(m.id, withOvershoot(m.alignmentZones, m.metrics, n)))} />
          <p className="k-caption muted">{t("Round letters go slightly past the lines so they look the same height.")}</p>
        </section>
      </div>

      <Docked group="lines" label={t("Lines")} className="fm-side">
        <section aria-labelledby="fm-lines">
          <h3 id="fm-lines" className="k-body-strong">{t("Lines")}</h3>
          {HEIGHTS.slice(0, 3).map((h) => chip(t(h.label), m.metrics[h.key], (v) => setHeight(h.key, num(v))))}
          <label className="fp-field is-fixed" title={t("Every other line is measured from the baseline.")}><span className="k-caption muted">{t("Baseline")}</span>
            <input className="metric-input" aria-label={t("Baseline")} value="0" readOnly />
          </label>
          {chip(t("Descender"), m.metrics.descender, (v) => setHeight("descender", num(v)))}
          {named.map((n, i) => n.values[m.id] && chip(n.name, n.values[m.id].position, (v) => drop(`named:${i}`, num(v))))}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setNamedMetrics([...named, {
            name: t("Metric {n}", { n: named.length + 1 }),
            values: Object.fromEntries(info.masters.map((x) => [x.id, { position: Math.round(x.metrics.xHeight / 2), size: 0 }])),
          }]))}>{t("+ Line of my own")}</button>
        </section>
        <section aria-labelledby="fm-slant" data-find={t("Italic angle")}>
          <h3 id="fm-slant" className="k-body-strong">{t("Slant")}</h3>
          {chip(t("Angle"), m.metrics.italicAngle, (v) => setHeight("italicAngle", num(v)), "°")}
        </section>
        <section aria-labelledby="fm-stems">
          <h3 id="fm-stems" className="k-body-strong">{t("Stems")}</h3>
          <div className="fd-pair">
            {chip(t("Upright"), upright < 0 ? "" : m.stems[upright].value, typeStem(false, t("Upright")))}
            {chip(t("Flat"), flat < 0 ? "" : m.stems[flat].value, typeStem(true, t("Flat")))}
          </div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={measurable.some((g) => !g)}
            title={measurable.some((g) => !g) ? t("Draw H and n first") : undefined} onClick={() => measure().catch(onError)}>{t("Measure from H and n")}</button>
        </section>
        <section aria-labelledby="fm-size">
          <h3 id="fm-size" className="k-body-strong">{t("Font size")}</h3>
          <div className="fm-size">
            {chip(t("Units per em"), info.unitsPerEm, (v) => {
              const upm = num(v);
              if (!Number.isInteger(upm) || upm < 16 || upm > 16384) { onError(t("Units per em must be a whole number between 16 and 16384.")); return false; }
              return apply(() => backend.setFontInfo(info.familyName, upm, info.versionMajor, info.versionMinor));
            })}
            <button type="button" className="btn btn-secondary btn-sm" aria-expanded={scaling || searching} onClick={() => setScaling((s) => !s)}>{t("Scale…")}</button>
          </div>
          {(scaling || searching) && (
            <label className="fp-field" title={t("Outlines, metrics and kerning are scaled with it. You can undo this.")}><span className="k-caption muted">{t("Scale the font to")}</span>
              <Field label={t("Scale the font to")} value="" width="100%" placeholder="2000" onCommit={(v) => (v.trim() ? apply(() => backend.scaleUpm(Math.round(num(v)))) : undefined)} />
            </label>
          )}
        </section>
        <details className="fd-expert" open={expert || searching} onToggle={(e) => setExpert(e.currentTarget.open)}>
          <summary><span className="k-body-strong">{t("Expert")}</span><span className="k-caption muted">{t("zones, underline, hhea, typo, win")}</span></summary>
          <div className="fd-expert-body">
            {others.map(({ s, i }) => (
              // Stems have no id; their place in the list is what the command takes.
              <label key={i} className="info-field"><span className="k-caption muted">{s.name} · {s.horizontal ? t("Horizontal") : t("Vertical")}</span>
                <Field label={`${m.name} ${s.name}`} value={s.value} width="100%" onCommit={(v) => saveStems(m.stems.map((x, j) => (j === i ? { ...x, value: num(v) } : x)))} />
              </label>
            ))}
            <div className="fd-pair">{[...SPACING, ...UNDERLINE].map(spacingField)}</div>
            <label className="check-row">
              <input type="checkbox" checked={info.useTypoMetrics} onChange={(e) => apply(() => backend.setUseTypoMetrics(e.target.checked))} />
              <span className="k-body">{t("Use Typo Metrics")}</span>
            </label>
            {info.masters.length > 1 && (
              <label className="check-row">
                <input type="checkbox" checked={together} onChange={(e) => onTogether(e.target.checked)} />
                <span className="k-body">{t("A metric typed here changes every master")}</span>
              </label>
            )}
            <p className="k-caption muted">{t("Zones, TrueType hints and each master's parameters are with the masters.")}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onMore}>{t("Open Masters and axes")}</button>
          </div>
        </details>
      </Docked>
    </div>
  );
}

/** How far round letters go past the lines, saved when the slider is let go. */
function Overshoot({ value, onCommit }: { value: number; onCommit: (v: number) => unknown }) {
  const [at, setAt] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setAt(value); }
  const settle = () => { if (at !== value) onCommit(at); };
  return (
    <label className="fs-slider">
      <span className="k-body">{t("Amount")}</span>
      <output className="k-code">{at}</output>
      <input type="range" min={0} max={Math.max(20, value)} value={at} aria-label={t("Amount")} onChange={(e) => setAt(Number(e.target.value))} onPointerUp={settle} onKeyUp={settle} onBlur={settle} />
    </label>
  );
}
