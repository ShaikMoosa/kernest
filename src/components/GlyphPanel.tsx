import type { ReactNode } from "react";
import type { ColorLabel, DocStatus, FontView, GlyphProperty, GlyphSummary, MetricChanges } from "../lib/backend";
import { evalField } from "../lib/infoMeasure";
import { fitOperation } from "../lib/fitTension";
import type { FitRange } from "../lib/fitRange";
import { t, tn } from "../lib/i18n";
import { EffectCards, type EffectsHost } from "./editor/EffectsPanel";
import { FitCurveControls } from "./FitCurveControls";
import { FontPalette, paletteAffine } from "./FontPalette";
import { ColorLabelPicker, GlyphPropertiesFields } from "./GlyphPropertiesFields";
import { PanelSection } from "./ui/PanelSection";
import { SharedShapes, SharedStroke } from "./SharedStroke";
import { Segmented } from "./ui/Segmented";
import { Switch } from "./ui/Switch";

type Metric = "lsb" | "width" | "rsb";
export interface GlyphPanelProps {
  /** The Board's order, as drawn. */
  board?: boolean;
  font: FontView;
  glyphs: GlyphSummary[];
  allMasters: boolean;
  onAllMasters: (all: boolean) => void;
  fit: { range: FitRange; fromFont: boolean };
  effects?: EffectsHost;
  onOpen: (name: string) => void;
  onBatch?: (operation: string, allMasters?: boolean) => void;
  onBatchTransform?: (names: string[], affine: number[], origin: number, allMasters: boolean) => Promise<void>;
  /** A change to the stems the selected glyphs share was applied. */
  onStems?: (status: DocStatus) => void;
  onBatchMetrics?: (names: string[], metrics: MetricChanges, allMasters: boolean) => Promise<void>;
  onSetMetric?: (glyph: string, metric: Metric, value: number) => Promise<void>;
  /** A null side is kept as it is on each glyph. */
  onSetGroups?: (names: string[], left: string | null, right: string | null) => Promise<void>;
  onSetTags?: (names: string[], tags: string[]) => Promise<void>;
  onUpdateInfo?: (names: string[]) => void;
  onSetExport?: (names: string[], exportGlyph: boolean) => void;
  onSetColorLabel?: (names: string[], layer: string | null, label: ColorLabel | null) => Promise<void>;
  onRenameGlyph?: (glyph: string, name: string) => void;
  onSetUnicodes?: (glyph: string, text: string) => Promise<void>;
  onSetProductionName?: (glyph: string, name: string) => Promise<void>;
  onSetDirection?: (glyph: string, direction: string) => Promise<void>;
  onSetVertical?: (glyph: string, which: "advance" | "tsb" | "bsb" | "reset", value: number | null) => Promise<void>;
  onSetGlyphProperty?: (names: string[], property: GlyphProperty, value: string) => Promise<void>;
}

/** The value every glyph has, or null when they differ. */
const shared = <T,>(values: T[]): T | null => (values.every((v) => v === values[0]) ? values[0] : null);

/** A field that keeps what is typed until Enter or leaving it; Esc puts it back.
 *  With `short` it is one filled box, the short word inside and `label` its name. */
function Field({ label, short, value, mixed, placeholder, id, inputMode, onCommit }: { label: string; short?: string; value: string; mixed?: boolean; placeholder?: string; id?: string; inputMode?: "decimal"; onCommit: (value: string) => void }) {
  return (
    <label className={short ? `field-inline${mixed ? " is-mixed" : ""}` : "field"}>
      <span className={short ? undefined : "k-caption muted"}>{short ?? label}</span>
      <input key={`${mixed}:${value}`} id={id} className={short ? undefined : "text-input"} aria-label={short ? label : undefined} inputMode={inputMode} defaultValue={value} placeholder={mixed ? t("Mixed") : placeholder}
        onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== value) { e.currentTarget.value = value; onCommit(v); } }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = value; e.currentTarget.blur(); } }} />
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="inspector-section glyph-panel-section" aria-label={title}>
      <h3 className="inspector-title">{title}</h3>
      {children}
    </section>
  );
}

/** The right panel for one glyph or many (SMO-535). */
export function GlyphPanel(p: GlyphPanelProps) {
  const { font, glyphs } = p;
  const one = glyphs.length === 1 ? glyphs[0] : null;
  if (!glyphs.length) {
    return (
      <header className="inspector-head">
        <h2 className="k-subtitle">{t("No glyph selected")}</h2>
        <span className="k-caption muted">{t("Select a glyph to see its metrics.")}</span>
      </header>
    );
  }
  const names = glyphs.map((g) => g.name);
  // One set of fields per selection, so a half-typed value never moves to another glyph.
  const key = names.join("\n");
  const several = font.masters.length > 1;
  const all = several && p.allMasters;
  /** The angle boxes show "0°", so the sign may come back with the number. */
  const number = (text: string) => { const v = text.replace("°", "").trim(); return v === "" || !Number.isFinite(Number(v)) ? null : Number(v); };

  /** A number, a sum such as 300+20, or +10, *2 and /2 on what each glyph has. */
  const setMetric = (metric: Metric, text: string) => {
    const plus = evalField(text, 0);
    if (plus === null) return;
    // What is typed is linear in the old value, so two tries give both parts of it.
    const times = evalField(text, 1)! - plus;
    if (one && !all && p.onSetMetric) {
      const old = one[metric];
      if (times !== 0 && old === null) return;
      const v = times * (old ?? 0) + plus;
      if (metric !== "width" || v >= 0) p.onSetMetric(one.name, metric, v).catch(() => {});
    } else if (times !== 0 || metric !== "width" || plus >= 0) {
      p.onBatchMetrics?.(names, { [metric]: times === 0 ? plus : { times, plus } }, all).catch(() => {});
    }
  };
  const transform = (change: Partial<{ scale: number; rot: number; slant: number; mh: boolean; mv: boolean }>) => {
    const { scale = 100, rot = 0, slant = 0, mh = false, mv = false } = change;
    // Around the middle of each glyph's own box.
    p.onBatchTransform?.(names, paletteAffine({ sx: scale, sy: scale, rot, kx: slant, ky: 0, mh, mv }), 4, all).catch(() => {});
  };
  const setGroup = (side: "left" | "right", text: string) => {
    p.onSetGroups?.(names, side === "left" ? text : null, side === "right" ? text : null).catch(() => {});
  };
  const setTags = (text: string) => {
    p.onSetTags?.(names, text.split(",").map((x) => x.trim()).filter(Boolean)).catch(() => {});
  };

  const tags = shared(glyphs.map((g) => g.tags.join(", ")));
  const left = shared(glyphs.map((g) => g.leftGroup ?? ""));
  const right = shared(glyphs.map((g) => g.rightGroup ?? ""));
  const exported = glyphs.every((g) => g.export);
  const em = font.metrics.ascender - font.metrics.descender;

  const h = font.glyphs.find((g) => g.name === "H");
  const matchH = () => {
    if (h?.lsb == null || h.rsb == null) return;
    p.onBatchMetrics?.(names, { lsb: { like: "H" }, rsb: { like: "H" } }, all).catch(() => {});
  };
  const centre = () => { p.onBatchMetrics?.(names, { lsb: { centre: true }, rsb: { centre: true } }, all).catch(() => {}); };
  const flips = (
    <div className="row glyph-panel-flips">
      <button type="button" className="btn btn-secondary btn-sm" title={t("Mirror horizontally (flip left to right)")} onClick={() => transform({ mh: true })}>{t("Flip")} ↔</button>
      <button type="button" className="btn btn-secondary btn-sm" title={t("Mirror vertically (flip top to bottom)")} onClick={() => transform({ mv: true })}>{t("Flip")} ↕</button>
    </div>
  );
  const turn = <Field label={t("Rotate °")} short={t("Turn")} inputMode="decimal" value="0°" onCommit={(v) => { const n = number(v); if (n) transform({ rot: n }); }} />;

  const exportSwitch = p.onSetExport && (
    <Switch label={one ? t("Export this glyph") : t("Export these glyphs")} hint={!exported && glyphs.some((g) => g.export) ? t("Mixed") : undefined}
      checked={exported} onChange={(on) => p.onSetExport?.(names, on)} />
  );
  const details = (
      <Section title={t("Details")}>
        {p.onSetTags && <Field short={t("Tags")} label={t("Tags")} value={tags ?? ""} mixed={tags === null} placeholder={t("tag, tag")} onCommit={setTags} />}
        {p.onSetColorLabel && <ColorLabelPicker row caption="Colour label" current={glyphs.map((g) => g.colorLabel)} onPick={(c) => p.onSetColorLabel!(names, null, c)} />}
        {!p.board && exportSwitch}
      </Section>
  );
  const folds = (<>
      <PanelSection title={t("More details")} defaultOpen={false} storageKey="kernest.glyphPanel.more" summary={t("script, category, writing direction")}>
        {one && p.onRenameGlyph && (
          <Field id="glyph-name" label={t("Name")} value={one.name} onCommit={(v) => { if (v) p.onRenameGlyph?.(one.name, v); }} />
        )}
        {one && p.onSetUnicodes && (
          <Field label={t("Unicode")} value={one.unicodes.join(", ")} placeholder={t("unencoded")} onCommit={(v) => { p.onSetUnicodes?.(one.name, v).catch(() => {}); }} />
        )}
        {one && <>
          <span className="k-caption muted">{[t(one.category), one.subcategory ? t(one.subcategory) : null, t(one.script), one.unicode ? `U+${one.unicode}` : t("unencoded")].filter(Boolean).join(" · ")}</span>
          <div className="glyph-props-preview" aria-hidden="true">
            {one.svg ? (
              <svg viewBox={`${one.width / 2 - em / 2} ${-font.metrics.ascender} ${em} ${em}`}><path d={one.svg} transform="scale(1,-1)" /></svg>
            ) : <span className="glyph-placeholder">{one.character?.trim() ?? ""}</span>}
          </div>
          <button type="button" className="btn btn-secondary edit-glyph" onClick={() => p.onOpen(one.name)}>{t("Edit glyph")} · Enter</button>
          {p.onSetDirection && (
            <label className="field">
              <span className="k-caption muted">{t("Writing direction")}</span>
              <select className="select" value={one.direction ?? ""} onChange={(e) => { p.onSetDirection?.(one.name, e.target.value).catch(() => {}); }}>
                <option value="">{t("Automatic")}</option>
                <option value="LTR">{t("Left to right")}</option>
                <option value="RTL">{t("Right to left")}</option>
                <option value="BIDI">{t("Both directions")}</option>
              </select>
            </label>
          )}
          {p.onSetVertical && one.vertical && (
            <fieldset className="vertical-metrics" title={t("Spacing for vertical typesetting. Editing a value turns vertical metrics on for the font.")}>
              <legend className="k-caption muted">{t("Vertical metrics")}</legend>
              <div className="metric-row">
                {([["tsb", "TSB"], ["advance", "Height"], ["bsb", "BSB"]] as const).map(([which, label]) => {
                  const value = one.vertical![which];
                  return <Field key={which} label={t(label)} inputMode="decimal" value={value === null ? "" : String(Math.round(value))} placeholder="—"
                    onCommit={(v) => { const n = number(v); if (n !== null) p.onSetVertical?.(one.name, which, n).catch(() => {}); }} />;
                })}
              </div>
              {one.vertical.own && <button type="button" className="link-btn k-caption" onClick={() => { p.onSetVertical?.(one.name, "reset", null).catch(() => {}); }}>{t("Use the default vertical metrics")}</button>}
            </fieldset>
          )}
          {p.onSetProductionName && (
            <Field label={t("Production name")} value={one.productionName ?? ""} placeholder={one.name} onCommit={(v) => { p.onSetProductionName?.(one.name, v).catch(() => {}); }} />
          )}
        </>}
        {p.onSetColorLabel && <ColorLabelPicker caption="Layer colour" current={glyphs.map((g) => g.layerColorLabel)} onPick={(c) => p.onSetColorLabel!(names, font.masterId, c)} />}
        {p.onSetGlyphProperty && <GlyphPropertiesFields glyphs={glyphs} onSet={p.onSetGlyphProperty} />}
        {p.onStems && (
          <>
            <h4 className="k-label">{t("Shared shapes")}</h4>
            <SharedStroke stroke="upright" font={font} names={names} allMasters={all} onChanged={p.onStems} />
            <SharedStroke stroke="flat" font={font} names={names} allMasters={all} onChanged={p.onStems} />
          </>
        )}
      {p.onBatchTransform && p.onBatchMetrics && (
        <PanelSection title={t("Separate scales, origin and metrics")} defaultOpen={false}>
          <FontPalette count={glyphs.length} masters={font.masters.length}
            onTransform={(affine, origin, every) => p.onBatchTransform!(names, affine, origin, every)}
            onSetMetrics={(m, every) => p.onBatchMetrics!(names, m, every)} />
        </PanelSection>
      )}
        {p.onUpdateInfo && <button type="button" className="btn btn-secondary btn-sm" onClick={() => p.onUpdateInfo?.(names)}>{t("Update Glyph Info")}</button>}
      </PanelSection>

      {p.effects && (
        <PanelSection title={t("Effects")} defaultOpen={false} storageKey="kernest.glyphPanel.effects" summary={one ? undefined : tn(glyphs.length, "on {n}", "on all {n}")}>
          <EffectCards effects={p.effects} />
        </PanelSection>
      )}

      {p.onBatch && (
        <PanelSection title={t("Curves")} defaultOpen={false} storageKey="kernest.glyphPanel.curves" summary={t("fit handles")}>
          <FitCurveControls range={p.fit.range} fromFont={p.fit.fromFont} disabled={false} onApply={(action) => p.onBatch?.(fitOperation(action), all)}>
            <p className="k-caption muted fit-curve-status">{t("Fits every curve of the selected glyphs.")}</p>
          </FitCurveControls>
        </PanelSection>
      )}
  </>);

  return (
    <div key={key} className={`glyph-panel${p.board ? " is-board" : ""}`}>
      <header className="inspector-head">
        <h2 className="k-subtitle">{one ? <bdi>{t("{name} selected", { name: one.name })}</bdi> : tn(glyphs.length, "{n} glyph selected", "{n} glyphs selected")}</h2>
        {p.board && !one && (
          <div className="glyph-panel-thumbs" aria-hidden="true">
            {glyphs.slice(0, 8).map((g) => (
              <span key={g.name}>
                {g.svg ? <svg viewBox={`${g.width / 2 - em / 2} ${-font.metrics.ascender} ${em} ${em}`}><path d={g.svg} transform="scale(1,-1)" /></svg> : g.character?.trim()}
              </span>
            ))}
            {glyphs.length > 8 && <span className="k-caption muted">+{glyphs.length - 8}</span>}
          </div>
        )}
        {several && (
          <div className="glyph-panel-scope">
            <span className="k-caption muted">{t("Changes go to")}</span>
            <Segmented label={t("Changes go to")} value={all ? "all" : "one"} onChange={(v) => p.onAllMasters(v === "all")}
              options={[{ value: "one", label: t("This master") }, { value: "all", label: t("All masters") }]} />
          </div>
        )}
      </header>

      {p.board && p.onStems && (
        <Section title={t("Shared shapes")}>
          <SharedShapes font={font} names={names} allMasters={all} onChanged={p.onStems} />
        </Section>
      )}

      <Section title={t("Spacing")}>
        <div className="metric-row">
          {([["lsb", t("Left"), t("L")], ["width", t("Width"), t("W")], ["rsb", t("Right"), t("R")]] as const).map(([metric, label, short]) => {
            const value = shared(glyphs.map((g) => (g[metric] === null ? "" : String(Math.round(g[metric] as number)))));
            return <Field key={metric} label={label} short={short} inputMode="decimal" value={value ?? ""} mixed={value === null} placeholder="—" onCommit={(v) => setMetric(metric, v)} />;
          })}
        </div>
        {p.board && p.onBatchMetrics && (
          <div className="row glyph-panel-flips">
            <button type="button" className="btn btn-secondary btn-sm" disabled={h?.lsb == null || h?.rsb == null} title={t("Give these glyphs the left and right spacing of H")} onClick={matchH}>{t("Match H")}</button>
            <button type="button" className="btn btn-secondary btn-sm" title={t("Make the left and right spacing equal, keeping each width")} onClick={centre}>{t("Centre each")}</button>
          </div>
        )}
      </Section>

      {!p.board && p.onBatchTransform && (
        <Section title={t("Transform")}>
          <div className="metric-row">
            <Field label={t("Scale %")} short={t("Scale")} inputMode="decimal" value="100" onCommit={(v) => { const n = number(v); if (n) transform({ scale: n }); }} />
            {turn}
            <Field label={t("Slant °")} short={t("Slant")} inputMode="decimal" value="0°" onCommit={(v) => { const n = number(v); if (n) transform({ slant: n }); }} />
          </div>
          {flips}
        </Section>
      )}

      {p.onSetGroups && (
        <Section title={t("Kerning groups")}>
          <div className="row">
            <Field short={t("Left")} label={t("Left group")} value={left ?? ""} mixed={left === null} onCommit={(v) => setGroup("left", v)} />
            <Field short={t("Right")} label={t("Right group")} value={right ?? ""} mixed={right === null} onCommit={(v) => setGroup("right", v)} />
          </div>
        </Section>
      )}

      {p.board ? (<>
        {p.onBatchTransform && (
          <Section title={t("Transform")}>
            <div className="metric-row">
              <Field label={t("Scale %")} short={t("Scale")} inputMode="decimal" value="100" onCommit={(v) => { const n = number(v); if (n) transform({ scale: n }); }} />
              <Field label={t("Slant °")} short={t("Slant")} inputMode="decimal" value="0°" onCommit={(v) => { const n = number(v); if (n) transform({ slant: n }); }} />
            </div>
          </Section>
        )}
        <section className="inspector-section glyph-panel-section">{exportSwitch}</section>
        <PanelSection title={t("More")} defaultOpen={false} storageKey="kernest.glyphPanel.boardMore">
          {p.onBatchTransform && <>{turn}{flips}</>}
          {details}
          {folds}
        </PanelSection>
      </>) : (<>
        {details}
        {folds}
      </>)}
    </div>
  );
}
