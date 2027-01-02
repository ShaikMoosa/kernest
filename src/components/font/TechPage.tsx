// SMO-537 · The Font tech page as drawn: one card a subject, with everything the
// drawing has no room for folded inside its card.
import { Fragment, useState, type ReactNode } from "react";
import { DEFAULT_HINTING, DEFAULT_PS_HINTING, backend, type FontInfo, type GaspRange, type Hinting, type Sharpness } from "../../lib/backend";
import { num } from "../../lib/fontFields";
import { t, tn } from "../../lib/i18n";
import { saveExportChoice, useExportChoice } from "../../lib/useExport";
import { AddIcon, CloseIcon } from "../Icons";
import { Segmented } from "../ui/Segmented";
import { Switch } from "../ui/Switch";
import { Field, type Apply } from "./fields";
import { TechHead } from "./TechHead";

/** ttfautohint's own defaults, shown as placeholders (option values, not prose). */
const TTFA_DEFAULTS = { stemWidthMode: "qsq", defaultScript: "latn", fallbackScript: "none" };

/** The gasp flags, in bit order. */
const GASP_FLAGS: [number, string, string][] = [
  [1, "Gridfit", "Snap outlines to the pixel grid (hinting) at these sizes"],
  [2, "Grayscale", "Smooth edges with grayscale at these sizes"],
  [4, "Symmetric gridfit", "ClearType: gridfit in both directions"],
  [8, "Symmetric smoothing", "ClearType: smooth in both directions"],
];

/** A new range goes before the last one, which has to stay the end of all sizes. */
function withRange(rows: GaspRange[]): GaspRange[] {
  if (rows.length === 0) return [{ maxPpem: 8, flags: 2 }, { maxPpem: 65535, flags: 15 }];
  const before = rows.length > 1 ? rows[rows.length - 2].maxPpem : 0;
  const next = [...rows];
  next.splice(rows.length - 1, 0, { maxPpem: Math.min(before + 8, 65534), flags: 15 });
  return next;
}

/** "up to 8 px", "9–50 px", "above 50 px". */
function rangeLabel(rows: GaspRange[], i: number): string {
  const from = i ? rows[i - 1].maxPpem + 1 : 0;
  const to = rows[i].maxPpem;
  if (to === 65535) return i ? t("above {n} px", { n: from - 1 }) : t("all sizes");
  return i ? t("{a}–{b} px", { a: from, b: to }) : t("up to {n} px", { n: to });
}

/** Editor for the gasp table ("gasp Table"): one row per size range, with its flags. */
function GaspEditor({ gasp, onApply }: { gasp: GaspRange[]; onApply: (gasp: GaspRange[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState<GaspRange[] | null>(null);
  const rows = draft ?? gasp;
  const set = (i: number, p: Partial<GaspRange>) => setDraft(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="fi-gasp">
      {rows.length === 0 && <p className="k-caption muted">{t("No gasp table: the autohinter writes its own, and unhinted fonts have none.")}</p>}
      {rows.map((r, i) => (
        <div key={i} className="fi-row fi-gasp-row">
          <label className="info-field" title={t("This range covers sizes up to this many pixels per em. The last range must end at 65535.")}><span className="k-caption muted">{t("Up to (px)")}</span>
            <Field label={t("gasp range {n} size", { n: i + 1 })} value={r.maxPpem} onCommit={(v) => {
              const n = Number(v);
              if (!Number.isInteger(n) || n < 0 || n > 65535) return false;
              set(i, { maxPpem: n });
            }} />
          </label>
          {GASP_FLAGS.map(([bit, en, hintEn]) => (
            <label key={bit} className="check-row" title={t(hintEn)}>
              <input type="checkbox" checked={(r.flags & bit) !== 0} aria-label={t("{flag} for gasp range {n}", { flag: t(en), n: i + 1 })}
                onChange={(e) => set(i, { flags: e.target.checked ? r.flags | bit : r.flags & ~bit })} />
              <span className="k-caption">{t(en)}</span>
            </label>
          ))}
          <button type="button" className="icon-btn" aria-label={t("Remove gasp range {n}", { n: i + 1 })} onClick={() => setDraft(rows.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
        </div>
      ))}
      {draft && (
        <div className="fi-actions">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft(null)}>{t("Discard")}</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={async () => { if (await onApply(draft)) setDraft(null); }}>{t("Apply gasp table")}</button>
        </div>
      )}
    </div>
  );
}

/** One card: a heading, what is done from the top of it, and its settings. */
function Card({ id, title, find, action, wide, className, children }: {
  id: string; title: string;
  /** Older names of what is on the card, so search still finds it. */
  find?: string; action?: ReactNode; wide?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <section className={`fi-section ft-card${wide ? " ft-wide" : ""}${className ? ` ${className}` : ""}`} data-group="tech" aria-labelledby={id} data-find={find}>
      <div className="ft-card-head">
        <h3 id={id} className="k-subtitle">{title}</h3>
        <span className="spacer" />
        {action}
      </div>
      {children}
    </section>
  );
}

/** What a card folds away; searching opens it. */
function More({ summary, open, children }: { summary: string; open: boolean; children: ReactNode }) {
  return (
    <details className="ft-more" open={open || undefined}>
      <summary className="k-caption muted">{summary}</summary>
      <div className="fd-expert-body">{children}</div>
    </details>
  );
}

/** A number box with its name inside it. */
function Box({ name, unit, value, onCommit, title, placeholder }: {
  name: string; unit?: string; value: string | number; onCommit: (v: string) => unknown; title?: string; placeholder?: string;
}) {
  return (
    <label className="fp-field ft-box" title={title}>
      <span className="k-caption muted">{name}</span>
      <Field label={name} value={value} placeholder={placeholder} width={unit ? `${String(value).length + 1}ch` : "100%"} onCommit={onCommit} />
      {unit && <span className="k-code">{unit}</span>}
    </label>
  );
}

interface Props {
  info: FontInfo;
  apply: Apply;
  onError: (e: unknown) => void;
  searching: boolean;
  /** Where zones and stems are edited. */
  onMasters: () => void;
  /** Where the font is seen hinted, size by size. */
  onSmallSizes: () => void;
  /** The settings for hints made by hand. */
  manual: ReactNode;
  familyZones: ReactNode;
  /** The large character set's card; null where it isn't offered. */
  cid: ReactNode;
  /** The custom parameters' table, and the menus that add a known one. */
  params: ReactNode;
  paramAdders: ReactNode;
  onCopy: () => void;
  onPaste: () => void;
}

export function TechPage({ info, apply, onError, searching, onMasters, onSmallSizes, manual, familyZones, cid, params, paramAdders, onCopy, onPaste }: Props) {
  const exportChoice = useExportChoice();
  const h = info.hinting;
  const setH = (p: Partial<Hinting>) => apply(() => backend.setHinting({ ...h, ...p }));
  // Until the font chooses, it follows Export's own tick.
  const sharpness: Sharpness = h.sharpness ?? (exportChoice.autohint ? "automatic" : "off");
  const whole = (label: string, save: (n: number) => unknown, min = 0, max = 65535) => (v: string) => {
    const n = num(v);
    if (!Number.isInteger(n) || n < min || n > max) { onError(t("{name}: enter a whole number.", { name: label })); return false; }
    return save(n);
  };
  const optNum = (key: "hintingLimit" | "fallbackStemWidth", label: string) => (v: string) => (v.trim() === "" ? setH({ [key]: undefined }) : whole(label, (n) => setH({ [key]: n }))(v));
  const text = (key: "stemWidthMode" | "defaultScript" | "fallbackScript" | "xHeightSnappingExceptions") => (v: string) => setH({ [key]: v.trim() === "" ? undefined : v.trim() });
  const sorted = [...info.gasp].sort((a, b) => a.maxPpem - b.maxPpem);
  const grid = (spacing: number, subdivision: number) => apply(() => backend.setGrid({ spacing, subdivision }));
  const byHand = differs(info) || exportChoice.afm;
  const master = info.masters.find((m) => m.id === info.defaultMasterId) ?? info.masters[0];
  const zones = master?.alignmentZones.length ?? 0;
  const stems = master?.stems.length ?? 0;

  return (
    <Fragment>
      <TechHead plain={!byHand} />

      <Card id="ft-sharp" title={t("Small-size sharpness")} find={`${t("Hinting")} ${t("Autohint")}`}
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={onSmallSizes}>{t("Open small sizes")}</button>}>
        <Segmented<Sharpness> label={t("Small-size sharpness")} value={sharpness} onChange={(v) => setH({ sharpness: v })} options={[
          { value: "automatic", label: t("Automatic") },
          { value: "byHand", label: t("By hand") },
          { value: "off", label: t("Off") },
        ]} />
        <div className="ft-boxes">
          <Box name={t("From")} unit="px" value={h.rangeMin} title={t("Hinting starts at this many pixels per em")} onCommit={whole(t("From"), (n) => setH({ rangeMin: n }))} />
          <Box name={t("To")} unit="px" value={h.rangeMax} title={t("Above this size the font isn't hinted")} onCommit={whole(t("To"), (n) => setH({ rangeMax: n }))} />
          <Box name={t("Limit")} unit="px" value={h.hintingLimit ?? 200} title={t("Above this size no hinting instructions run at all (-G). 0 means no limit.")} onCommit={optNum("hintingLimit", t("Limit"))} />
        </div>
        <More summary={t("Fallback script, stem mode, x-height snapping and exceptions")} open={searching}>
          <div className="fi-row">
            <label className="info-field" title={t("Rounds the x-height up at small sizes for legibility; 0 is off")}><span className="k-caption muted">{t("Increase x-height up to (px)")}</span>
              <Field label={t("Increase x-height up to (px)")} value={h.increaseXHeight} onCommit={whole(t("Increase x-height up to (px)"), (n) => setH({ increaseXHeight: n }))} />
            </label>
            <label className="info-field" title={t("Stem width for glyphs the autohinter can't measure (-H). Empty uses the default master's first horizontal stem.")}><span className="k-caption muted">{t("Fallback stem width")}</span>
              <Field label={t("Fallback stem width")} value={h.fallbackStemWidth ?? ""} width={96} placeholder={t("From stems")} onCommit={optNum("fallbackStemWidth", t("Fallback stem width"))} />
            </label>
            <label className="info-field" title={t("Three letters for grayscale, GDI ClearType and DirectWrite ClearType: n natural, q quantized, s strong (-a). Kernest's autohinter always uses qsq.")}><span className="k-caption muted">{t("Stem width mode")}</span>
              <Field label={t("Stem width mode")} value={h.stemWidthMode ?? ""} placeholder={TTFA_DEFAULTS.stemWidthMode} numeric={false} onCommit={text("stemWidthMode")} />
            </label>
            <label className="info-field" title={t("The script whose rules hint glyphs no script covers (-D).")}><span className="k-caption muted">{t("Default script")}</span>
              <Field label={t("Default script")} value={h.defaultScript ?? ""} placeholder={TTFA_DEFAULTS.defaultScript} numeric={false} onCommit={text("defaultScript")} />
            </label>
            <label className="info-field" title={t("The script used for glyphs no script rules cover (-f). Empty leaves them unhinted.")}><span className="k-caption muted">{t("Fallback script")}</span>
              <Field label={t("Fallback script")} value={h.fallbackScript ?? ""} placeholder={TTFA_DEFAULTS.fallbackScript} numeric={false} onCommit={text("fallbackScript")} />
            </label>
            <label className="info-field" title={t("Sizes where the x-height isn't snapped, such as 8-12, 15 (-X). Empty lets Kernest pick them from the x-height zone.")}><span className="k-caption muted">{t("X-height snapping exceptions")}</span>
              <Field label={t("X-height snapping exceptions")} value={h.xHeightSnappingExceptions ?? ""} width={140} placeholder={t("Automatic")} numeric={false} onCommit={text("xHeightSnappingExceptions")} />
            </label>
          </div>
          <div className="fi-row">
            {([
              ["hintComposites", "Hint composites as whole glyphs", "Hint accented letters and other composites as whole glyphs, not through their components"],
              ["windowsCompatibility", "Windows compatibility", "Adds zones for usWinAscent and usWinDescent so nothing is clipped on Windows (-W)"],
              ["symbol", "Symbol font", "Hints the font without script rules (-s)"],
              ["adjustSubglyphs", "Adjust components", "Lets the hinter move the components of composite glyphs (-p)"],
              ["fallbackScaling", "Fallback scaling", "Scales glyphs of the fallback script instead of hinting them (-S)"],
              ["ttfaTable", "TTFA table", "Adds a table that records the autohint options used (-t)"],
              ["noInfo", "No version info", "Leaves the autohinter's details out of the version string (-n)"],
            ] as const).map(([key, en, hintEn]) => (
              <label key={key} className="check-row" title={t(hintEn)}>
                <input type="checkbox" checked={h[key] === true} onChange={(e) => setH({ [key]: key === "hintComposites" ? e.target.checked : e.target.checked || undefined })} />
                <span className="k-body">{t(en)}</span>
              </label>
            ))}
          </div>
          <h4 className="k-body-strong">{t("Manual TrueType hinting")}</h4>
          <p className="k-caption muted">{t("Settings for the hints made with the TrueType Instructor. A master or an export style can set its own as custom parameters.")}</p>
          {manual}
          <h4 className="k-body-strong">{t("Control instructions")}</h4>
          <p className="k-caption muted">{t("TTFAutohint control instructions, applied when exporting TrueType. One instruction per line.")}</p>
          <textarea className="notes-area control-area" aria-label={t("Control instructions")} spellCheck={false} defaultValue={info.controlInstructions} key={info.controlInstructions}
            placeholder={t("e.g. H point 0 yshift 0.5 @ 12")}
            onBlur={(e) => { const v = e.currentTarget.value; if (v !== info.controlInstructions) apply(() => backend.setControlInstructions(v)); }}
            onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.value = info.controlInstructions; e.currentTarget.blur(); } }} />
        </More>
      </Card>

      <Card id="ft-gasp" title={t("Smoothing by size")} find={t("gasp table")}
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => apply(() => backend.setGasp(withRange(info.gasp)))}><AddIcon size={14} /> {t("Range")}</button>}>
        <ul className="ft-chips">
          {sorted.length === 0 ? <li className="k-caption">{t("all sizes")}</li> : sorted.map((_, i) => <li key={i} className="k-caption">{rangeLabel(sorted, i)}</li>)}
        </ul>
        <p className="k-caption muted">{t("The gasp table. Automatic unless you add a range.")}</p>
        {sorted.length > 0 && (
          <More summary={t("Edit ranges")} open={searching}>
            <p className="k-caption muted">{t("How TrueType exports are rendered at each size range (gasp Table). It replaces the autohinter's own table.")}</p>
            <GaspEditor gasp={info.gasp} onApply={(gasp) => apply(() => backend.setGasp(gasp))} />
          </More>
        )}
      </Card>

      <Card id="ft-zones" title={t("Alignment zones and stems")} find={t("Alignment zones")}
        action={<button type="button" className="btn btn-ghost btn-sm" onClick={onMasters} title={t("Open Masters and axes")}>{t("Edit")}</button>}>
        <div className="ft-boxes">
          <span className="fp-field ft-box"><span className="k-caption muted">{t("Zones")}</span><span className="k-code">{zones}</span></span>
          <span className="fp-field ft-box"><span className="k-caption muted">{t("Stems")}</span><span className="k-code">{stems}</span></span>
        </div>
        <More summary={t("PostScript and TrueType zones, family zones, blue values")} open={searching}>
          <ul className="ft-masters">
            {info.masters.map((m) => (
              <li key={m.id} className="k-caption">{m.name}: {tn(m.alignmentZones.length, "{n} zone", "{n} zones")}, {tn(m.stems.length, "{n} stem", "{n} stems")}</li>
            ))}
          </ul>
          <p className="k-caption muted">{t("PostScript and TrueType zones are set for each master.")}</p>
          <div className="fi-row">
            {([
              ["blueScale", "Blue scale", "How strongly overshoots are kept at small sizes; 0.039625 is the usual value"],
              ["blueShift", "Blue shift", "How far an overshoot must reach past a zone to stay visible"],
              ["blueFuzz", "Blue fuzz", "Extra reach around each zone when matching edges"],
            ] as const).map(([key, en, hintEn]) => (
              <label key={key} className="info-field" title={t(hintEn)}><span className="k-caption muted">{t(en)}</span>
                <Field label={t(en)} value={info.psHinting[key]} onCommit={(v) => apply(() => backend.setPsHinting({ ...info.psHinting, [key]: num(v) }))} />
              </label>
            ))}
          </div>
          <div className="fi-row">
            {([
              ["familyBlues", "Family blues", "The family's top zones and baseline as bottom, top pairs, such as -10, 0, 700, 710. All styles then round them alike at small sizes."],
              ["familyOtherBlues", "Family other blues", "The family's zones below the baseline as bottom, top pairs."],
              ["stemSnapH", "Stem snap H", "Horizontal stem widths for StemSnapH. Empty uses the masters' horizontal stems, or measures them from the glyphs."],
              ["stemSnapV", "Stem snap V", "Vertical stem widths for StemSnapV. Empty uses the masters' vertical stems, or measures them from the glyphs."],
            ] as const).map(([key, en, hintEn]) => (
              <label key={key} className="info-field" title={t(hintEn)}><span className="k-caption muted">{t(en)}</span>
                <Field label={t(en)} value={(info.psHinting[key] ?? []).join(", ")} width={150} numeric={false} placeholder={key.startsWith("stem") ? t("From stems") : ""} onCommit={(v) => {
                  const list = numberList(v);
                  if (!list) { onError(t("{name}: enter numbers separated by commas.", { name: t(en) })); return false; }
                  return apply(() => backend.setPsHinting({ ...info.psHinting, [key]: list.length ? list : undefined }));
                }} />
              </label>
            ))}
          </div>
          <label className="check-row" title={t("Writes pairs of shallow curves, at most 20 units deep (such as cupped serifs), as flex hints, so they flatten at small sizes. OTF exports only.")}>
            <input type="checkbox" checked={!!info.psHinting.flex} onChange={(e) => apply(() => backend.setPsHinting({ ...info.psHinting, flex: e.target.checked || undefined }))} />
            <span className="k-body">{t("Flex hints")}</span>
            <span className="k-caption muted">{t("shallow curves in OTF exports")}</span>
          </label>
          <h4 className="k-body-strong">{t("Family zones")}</h4>
          <p className="k-caption muted">{t("Used by every style up to the size set above, so the family lines up at small sizes. Give as many zones as each master has, in the same order.")}</p>
          {familyZones}
          <p className="k-caption muted">{t("Zones and stems under Masters guide PostScript hinting. For TrueType, ttfautohint ignores manual zones it can't use.")}</p>
        </More>
      </Card>

      <Card id="ft-grid" title={t("Drawing grid")} find={`${t("Grid")} ${t("Subdivision")} ${t("Keyboard increments")}`}>
        <div className="ft-boxes">
          <Box name={t("Spacing")} value={info.grid?.spacing ?? 0} title={t("Distance between grid lines, in font units. 0 turns the grid off.")} onCommit={whole(t("Spacing"), (n) => grid(n, info.grid?.subdivision || 1))} />
          <Box name={t("Split")} value={info.grid?.subdivision ?? 1} title={t("Snap steps between two grid lines")} onCommit={whole(t("Split"), (n) => grid(info.grid?.spacing ?? 0, n))} />
        </div>
        <div className="ft-boxes">
          {([["small", t("Arrow"), t("How far the arrow keys move a selection in the edit view, in font units.")], ["big", t("Shift"), t("With Shift")], ["huge", t("Ctrl"), t("With Ctrl")]] as const).map(([key, label, title]) => (
            <Box key={key} name={label} value={info.keyboardIncrements[key]} title={title} onCommit={(v) => {
              const n = num(v);
              if (!Number.isFinite(n) || n <= 0 || n > 10000) { onError(t("{name}: enter a number above 0, up to 10000.", { name: label })); return false; }
              return apply(() => backend.setKeyboardIncrements({ ...info.keyboardIncrements, [key]: n }));
            }} />
          ))}
        </div>
      </Card>

      {cid}

      <Card id="ft-parts" title={t("Parts and names")} find={`${t("Disable automatic alignment")} ${t("Disable nice names")} ${t("Components and names")}`}>
        <div title={t("New components are placed by their anchors. Components already in the font keep their own setting.")}>
          <Switch label={t("Accents follow their base letter")} checked={!info.disablesAutomaticAlignment} onChange={(v) => apply(() => backend.setOtherSwitches(!v, info.disablesNiceNames))} />
        </div>
        <div title={t("Exported fonts use production names. Off keeps these glyph names.")}>
          <Switch label={t("Use friendly glyph names")} checked={!info.disablesNiceNames} onChange={(v) => apply(() => backend.setOtherSwitches(info.disablesAutomaticAlignment, !v))} />
        </div>
      </Card>

      <Card id="ft-old" title={t("Old apps")} find={t("Export kern table")}>
        <div title={t("Adds a legacy kern table with the kerning as glyph pairs to static fonts, for apps that don't read GPOS kerning (Export kern Table). Variable fonts never get one.")}>
          <Switch label={t("Add a kern table")} checked={info.exportKernTable} onChange={(v) => apply(() => backend.setExportKernTable(v))} />
        </div>
        <div title={t("Export writes a metrics file beside each static font, on this computer.")}>
          <Switch label={t("Write AFM files")} checked={exportChoice.afm} onChange={(v) => saveExportChoice("afm", v)} />
        </div>
      </Card>

      <Card id="ft-format" title={t("File format")} find={t(".glyphs format")}>
        <div className="ft-format">
          <span className="k-body muted">{t(".glyphs version")}</span>
          <Segmented label={t(".glyphs version")} value={String(info.glyphsVersion)} onChange={(v) => apply(() => backend.setGlyphsVersion(Number(v)))}
            options={(info.glyphsVersion === 4 ? [2, 3, 4] : [2, 3]).map((n) => ({ value: String(n), label: String(n) }))} />
        </div>
        <p className="k-caption muted">{t("Used when saving for the Glyphs app")}</p>
        <More summary={t("More versions")} open={searching}>
          <p className="k-caption muted">{t("The version .glyphs files are saved in. Saving warns about anything the version can't hold.")}</p>
          <label className="info-field">
            <span className="k-caption muted">{t("Format version")}</span>
            <select className="select" value={info.glyphsVersion} onChange={(e) => apply(() => backend.setGlyphsVersion(Number(e.target.value)))}>
              {[4, 3, 2].map((n) => <option key={n} value={n}>{t("Glyphs {n}", { n })}</option>)}
            </select>
          </label>
        </More>
      </Card>

      <Card id="ft-params" title={t("Custom parameters")} wide className="ft-params">
        <div className="ft-params-row">
          <p className="k-caption muted" title={t("Settings from a Glyphs source. They're kept with the font and written back by Save As .glyphs. Kernest applies the OS/2 and post table ones (fsType, panose, unicodeRanges, codePageRanges, isFixedPitch, strikeout, subscript and superscript), Export sbix Table, SBIX to SVG, Color Layers to SVG, Export COLR Table, Color Palette for CPAL and Color Palette for SVG when it exports; it keeps the others without using them. Masters can have their own under Masters › Parameters.")}>
            {t("Any other setting by name, for the font, a master or a style.")}
          </p>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary btn-sm" disabled={!info.customParameters.length} onClick={onCopy}>{t("Copy")}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onPaste}>{t("Paste")}</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setCustomParameters([...info.customParameters, { name: t("New parameter"), value: "1" }]))}>
            <AddIcon size={14} /> {t("Parameter")}
          </button>
        </div>
        {info.customParameters.length > 0 && params}
        <More summary={t("Add a known parameter")} open={searching}>
          <div className="fi-row">{paramAdders}</div>
        </More>
      </Card>
    </Fragment>
  );
}

function numberList(v: string): number[] | null {
  const parts = v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
  const nums = parts.map(Number);
  return nums.every(Number.isFinite) ? nums : null;
}

/** Whether anything on the page differs from a new font's. */
function differs(info: FontInfo): boolean {
  const same = (a: object, b: object) => Object.entries({ ...b, ...a }).every(([k, v]) => v === undefined || v === (b as Record<string, unknown>)[k]);
  const keys = info.keyboardIncrements;
  return !same(info.hinting, DEFAULT_HINTING)
    || !same(info.psHinting, DEFAULT_PS_HINTING)
    || info.gasp.length > 0
    || (info.ttFamilyZones?.length ?? 0) > 0
    || info.controlInstructions !== ""
    || (info.grid?.spacing ?? 0) > 1
    || keys.small !== 1 || keys.big !== 10 || keys.huge !== 100
    || info.cid !== null
    || info.disablesAutomaticAlignment || info.disablesNiceNames
    || info.exportKernTable
    || info.glyphsVersion !== 3
    || info.customParameters.length > 0;
}
