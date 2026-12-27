// The new layout's "Heights and lines" page (SMO-537).
import { useEffect, useState } from "react";
import { askUser } from "../../lib/confirm";
import { backend, type FontInfo, type GlyphSummary, type MasterView, type Metrics } from "../../lib/backend";
import { LINE_SPACING, num } from "../../lib/fontFields";
import { t } from "../../lib/i18n";
import { AddIcon } from "../Icons";
import { Segmented } from "../ui/Segmented";
import { Field, UpmFields, type Apply } from "./fields";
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

export function MetricsPage({ info, apply, version, together, onTogether, onMore }: {
  info: FontInfo;
  apply: Apply;
  version: number;
  /** A height typed or dragged here changes every master. */
  together: boolean;
  onTogether: (on: boolean) => void;
  /** Opens the page with zones, stems and the rest of a master. */
  onMore: () => void;
}) {
  const [picked, setPicked] = useState(info.defaultMasterId);
  const m: MasterView = info.masters.find((x) => x.id === picked) ?? info.masters[0];
  const [glyphs, setGlyphs] = useState<GlyphSummary[]>([]);
  useEffect(() => {
    let live = true;
    backend.fontView(m.id).then((v) => {
      if (live) setGlyphs(LETTERS.flatMap((c) => v.glyphs.find((g) => g.character === c && g.svg) ?? []));
    }, () => { if (live) setGlyphs([]); });
    return () => { live = false; };
  }, [m.id, version]);

  const spaced = SPACING.filter((s) => m.vertical?.[s.key] != null);
  const [byHand, setByHand] = useState(false);
  const hand = byHand || spaced.length > 0;
  const named = info.namedMetrics ?? [];

  const setHeight = (key: keyof Metrics, value: number) => (together
    ? apply(() => backend.setMetricEverywhere(key, value))
    : apply(() => backend.updateMaster(m.id, m.name, m.location, { ...m.metrics, [key]: value })));
  const setSpacing = (patch: MasterView["vertical"]) => apply(() => backend.setVerticalMetrics(m.id, { ...m.vertical, ...patch }));
  const automatic = async () => {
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

  const spacingField = ({ key, label }: (typeof LINE_SPACING)[number]) => (
    <label key={key} className="info-field"><span className="k-caption muted">{t(label)}</span>
      <Field label={`${m.name} ${t(label)}`} value={m.vertical?.[key] ?? ""} placeholder={t("auto")} width={88}
        onCommit={(v) => setSpacing({ [key]: v.trim() === "" ? null : num(v) })} />
    </label>
  );

  return (
    <div className="fm-page">
      <section className="fi-section" data-group="lines" aria-labelledby="fm-title">
        <div className="fi-head">
          <div>
            <h2 id="fm-title" className="k-subtitle">{t("Heights and lines")}</h2>
            <p className="k-caption muted">{t("Drag a line, or type a number")}</p>
          </div>
          <span className="spacer" />
          {info.masters.length > 1 && <Segmented label={t("Master")} value={m.id} onChange={setPicked} options={info.masters.map((x) => ({ value: x.id, label: x.name }))} />}
        </div>
        <HeightsCanvas key={m.id} lines={lines} glyphs={glyphs} onCommit={drop} />
        {info.masters.length > 1 && (
          <label className="check-row">
            <input type="checkbox" checked={together} onChange={(e) => onTogether(e.target.checked)} />
            <span className="k-body">{t("A metric typed here changes every master")}</span>
          </label>
        )}
      </section>
      <div className="fd-grid">
        <section className="fi-section" data-group="lines" aria-labelledby="fm-lines">
          <h2 id="fm-lines" className="k-subtitle">{t("Lines")}</h2>
          <div className="fi-row fi-row-top">
            {HEIGHTS.map((h) => (
              <label key={h.key} className="info-field"><span className="k-caption muted">{t(h.label)}</span>
                <Field label={`${m.name} ${t(h.label)}`} value={m.metrics[h.key]} width={88} onCommit={(v) => setHeight(h.key, num(v))} />
              </label>
            ))}
            <label className="info-field"><span className="k-caption muted">{t("Italic angle")}</span>
              <Field label={`${m.name} ${t("Italic angle")}`} value={m.metrics.italicAngle} width={88} onCommit={(v) => setHeight("italicAngle", num(v))} />
            </label>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setNamedMetrics([...named, {
            name: t("Metric {n}", { n: named.length + 1 }),
            values: Object.fromEntries(info.masters.map((x) => [x.id, { position: Math.round(x.metrics.xHeight / 2), size: 0 }])),
          }]))}><AddIcon size={14} /> {t("Line of my own")}</button>
        </section>
        <section className="fi-section" data-group="lines" aria-labelledby="fm-spacing">
          <h2 id="fm-spacing" className="k-subtitle">{t("Line spacing")}</h2>
          <Segmented label={t("Line spacing")} value={hand ? "hand" : "auto"} onChange={(v) => (v === "auto" ? automatic() : setByHand(true))}
            options={[{ value: "auto", label: t("Automatic") }, { value: "hand", label: t("By hand") }]} />
          {hand
            ? <div className="fi-row fi-row-top">{SPACING.map(spacingField)}</div>
            : <p className="k-caption muted">{t("Worked out from the ascender and descender on export.")}</p>}
          <label className="check-row">
            <input type="checkbox" checked={info.useTypoMetrics} onChange={(e) => apply(() => backend.setUseTypoMetrics(e.target.checked))} />
            <span className="k-body">{t("Use Typo Metrics")}</span>
          </label>
        </section>
        <section className="fi-section" data-group="lines" aria-labelledby="fm-stems">
          <h2 id="fm-stems" className="k-subtitle">{t("Stems")}</h2>
          {m.stems.length === 0 && <p className="k-caption muted">{t("No stems yet.")}</p>}
          <div className="fi-row fi-row-top">
            {m.stems.map((s, i) => (
              // Stems have no id; their place in the list is what the command takes.
              <label key={i} className="info-field"><span className="k-caption muted">{s.name} · {s.horizontal ? t("Horizontal") : t("Vertical")}</span>
                <Field label={`${m.name} ${s.name}`} value={s.value} width={88} onCommit={(v) => apply(() => backend.setStems(m.id, m.stems.map((x, j) => (j === i ? { ...x, value: num(v) } : x))))} />
              </label>
            ))}
          </div>
        </section>
        <section className="fi-section" data-group="lines" aria-labelledby="fm-size">
          <h2 id="fm-size" className="k-subtitle">{t("Font size")}</h2>
          <label className="info-field"><span className="k-caption muted">{t("Units per em")}</span>
            <span className="row"><UpmFields info={info} apply={apply} /></span>
          </label>
        </section>
        <section className="fi-section" data-group="lines" aria-labelledby="fm-expert">
          <h2 id="fm-expert" className="k-subtitle">{t("Expert")}</h2>
          <div className="fi-row fi-row-top">{UNDERLINE.map(spacingField)}</div>
          <p className="k-caption muted">{t("Zones, TrueType hints and each master's parameters are with the masters.")}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onMore}>{t("Open Weights (masters)")}</button>
        </section>
      </div>
    </div>
  );
}
