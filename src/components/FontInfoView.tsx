import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState } from "react";
import { askUser } from "../lib/confirm";
import { useSimpleMode } from "../lib/mode";
import { HeightsDrawing } from "./HeightsDrawing";
import { backend, errorMessage, nameRecordText, type Axis, type CustomParameter, type GlyphProcessing, type AxisValue, type DocStatus, type FontInfo, type ForeignMasterPreview, type GaspRange, type Hinting, type Instance, type Location, type MasterView, type Metrics, type NameOverrides, type NameRecord, type VariableFontSetting, type VerticalMetrics, type VirtualMaster, type NamedMetric, type Zone, type TtDeltas, type TtStem, type TtZone } from "../lib/backend";
import { designBounds, designToUser, hasMap, userToDesign } from "../lib/axisMap";
import { hasLabels, statStyleName } from "../lib/statName";
import { pickMasterSource } from "../lib/desktop";
import { AddIcon, CloseIcon, FolderIcon, SearchIcon } from "./Icons";
import { FeaturesSection } from "./FeaturesSection";
import { NotesPreview } from "./NotesPreview";
import { FS_TYPE_BITS, OS2_PARAMS, fsTypeBits, toggleFsType } from "../lib/os2Params";
import { ForeignMasterDialog } from "./ForeignMasterDialog";
import { pickFontSource } from "../lib/fontSources";
import { CidSection } from "./CidSection";

/** SMO-75 · The text tokens the export fills in (kernest_core::tokens::TOKENS). */
const TEXT_TOKENS: [string, string][] = [
  ["familyName", "The family name (an instance's own family, if it has one)"],
  ["styleName", "The style being exported, such as Bold"],
  ["year", "The year of the export"],
  ["version", "The version, such as 1.002"],
  ["versionMajor", "The major version number"],
  ["versionMinor", "The minor version number"],
  ["designer", "The designer"],
  ["manufacturer", "The manufacturer"],
  ["vendorID", "The four-letter vendor ID"],
];
import { t, tn, translateMessage } from "../lib/i18n";
import { infoGroups } from "../lib/settingsPages";

const AXIS_PRESETS: Axis[] = [
  { name: "Weight", tag: "wght", min: 100, default: 400, max: 900 },
  { name: "Width", tag: "wdth", min: 75, default: 100, max: 125 },
  { name: "Optical size", tag: "opsz", min: 8, default: 14, max: 72 },
  { name: "Slant", tag: "slnt", min: -12, default: 0, max: 0 },
  { name: "Italic", tag: "ital", min: 0, default: 0, max: 1 },
];

const SCOPE_CATEGORIES: [string, string][] = [["Letter", "Letter"], ["Number", "Number"], ["Punctuation", "Punctuation"], ["Mark", "Mark"], ["Symbol", "Symbol"]];
const SCOPE_CASES: [string, string][] = [["upper", "Uppercase"], ["lower", "Lowercase"], ["smallCaps", "Small caps"]];

/** Which glyphs a metric or stem is for, as a Glyphs filter (SMO-492). */
function ScopeFields({ filter, label, onChange }: { filter: string; label: string; onChange: (filter: string) => unknown }) {
  const parts: Record<string, string> = {};
  const simple = filter.split(" AND ").filter(Boolean).every((c) => {
    const m = /^\s*(category|script|case)\s*==\s*"([^"]*)"\s*$/.exec(c);
    if (m) parts[m[1]] = m[2];
    return !!m;
  });
  if (!simple) return <Field label={t("Filter of {name}", { name: label })} value={filter} width={220} numeric={false} onCommit={(v) => onChange(v)} />;
  const set = (key: string, value: string) => onChange(Object.entries({ ...parts, [key]: value }).filter(([, v]) => v).map(([k, v]) => `${k} == "${v}"`).join(" AND "));
  return (
    <>
      <select className="select" value={parts.category ?? ""} aria-label={t("Category of {name}", { name: label })} onChange={(e) => set("category", e.target.value)}>
        <option value="">{t("Any category")}</option>
        {SCOPE_CATEGORIES.map(([v, en]) => <option key={v} value={v}>{t(en)}</option>)}
      </select>
      <select className="select" value={parts.case ?? ""} aria-label={t("Case of {name}", { name: label })} onChange={(e) => set("case", e.target.value)}>
        <option value="">{t("Any case")}</option>
        {SCOPE_CASES.map(([v, en]) => <option key={v} value={v}>{t(en)}</option>)}
      </select>
      <Field label={t("Script of {name}", { name: label })} value={parts.script ?? ""} width={88} mono={false} numeric={false} placeholder={t("Any script")} onCommit={(v) => set("script", v.trim().toLowerCase())} />
    </>
  );
}

/** Name table IDs of the fields that can have values in other languages. */
const NAME_IDS: Partial<Record<string, number>> = {
  copyright: 0, trademark: 7, manufacturer: 8, designer: 9, description: 10,
  manufacturerUrl: 11, designerUrl: 12, license: 13, licenseUrl: 14, sampleText: 19,
};

/** Windows language IDs offered for localized names. */
const LANGUAGES: [number, string][] = [
  [0x0401, "العربية"], [0x0405, "Čeština"], [0x0406, "Dansk"], [0x0407, "Deutsch"], [0x0408, "Ελληνικά"],
  [0x0c0a, "Español"], [0x040c, "Français"], [0x040d, "עברית"], [0x0439, "हिन्दी"], [0x0410, "Italiano"],
  [0x0411, "日本語"], [0x0412, "한국어"], [0x0413, "Nederlands"], [0x0415, "Polski"], [0x0416, "Português"],
  [0x0419, "Русский"], [0x041d, "Svenska"], [0x041f, "Türkçe"], [0x0804, "中文（简体）"], [0x0404, "中文（繁體）"],
];

/**
 * The globe beside a name field (SMO-492): the field's values in other languages,
 * kept as "Name Table Entry" parameters, which export writes into the name table.
 */
function Localized({ id, label, params, onSave }: {
  id: number; label: string; params: CustomParameter[]; onSave: (list: CustomParameter[]) => Promise<boolean>;
}) {
  const head = new RegExp(`^\\s*${id}\\s+3\\s+1\\s+(\\d+)\\s*;\\s*`);
  const rows = params.flatMap((p, i) => {
    const m = p.name === "Name Table Entry" ? head.exec(p.value) : null;
    return m ? [{ i, lang: Number(m[1]), value: p.value.slice(m[0].length) }] : [];
  });
  const entry = (lang: number, value: string) => ({ name: "Name Table Entry", value: `${id} 3 1 ${lang}; ${value}`, disabled: false });
  const unused = LANGUAGES.filter(([code]) => !rows.some((r) => r.lang === code));
  return (
    <details className="fi-localized">
      <summary className="k-caption" title={t("{name} in other languages", { name: label })}>🌐 {rows.length || ""}</summary>
      {rows.map((r) => (
        <div key={r.lang} className="row">
          <span className="k-caption muted">{LANGUAGES.find(([code]) => code === r.lang)?.[1] ?? r.lang}</span>
          <Field label={`${label} ${r.lang}`} value={r.value} width={200} mono={false} numeric={false}
            onCommit={(v) => onSave(params.map((p, i) => (i === r.i ? entry(r.lang, v) : p)))} />
          <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: label })} onClick={() => onSave(params.filter((_, i) => i !== r.i))}><CloseIcon size={14} /></button>
        </div>
      ))}
      <select className="select" value="" aria-label={t("Add a language for {name}", { name: label })}
        onChange={(e) => { if (e.target.value) onSave([...params, entry(Number(e.target.value), "")]); }}>
        <option value="">{t("Add language…")}</option>
        {unused.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </details>
  );
}

/** Glyphs' language tags for the same languages; the family name is kept by tag. */
const LANGUAGE_TAGS: [string, number][] = [
  ["ARA", 0x0401], ["CSY", 0x0405], ["DAN", 0x0406], ["DEU", 0x0407], ["ELL", 0x0408],
  ["ESP", 0x0c0a], ["FRA", 0x040c], ["IWR", 0x040d], ["HIN", 0x0439], ["ITA", 0x0410],
  ["JAN", 0x0411], ["KOR", 0x0412], ["NLD", 0x0413], ["PLK", 0x0415], ["PTB", 0x0416],
  ["RUS", 0x0419], ["SVE", 0x041d], ["TRK", 0x041f], ["ZHS", 0x0804], ["ZHT", 0x0404],
];
const languageName = (tag: string) => {
  const code = LANGUAGE_TAGS.find(([x]) => x === tag)?.[1];
  return LANGUAGES.find(([x]) => x === code)?.[1] ?? tag;
};

/** The globe beside the family name: it has its own field, not a Name Table Entry. */
function LocalizedFamily({ names, onSave }: { names: Record<string, string>; onSave: (names: Record<string, string>) => Promise<boolean> }) {
  const label = t("Family name");
  const rows = Object.entries(names);
  return (
    <details className="fi-localized">
      <summary className="k-caption" title={t("{name} in other languages", { name: label })}>🌐 {rows.length || ""}</summary>
      {rows.map(([tag, value]) => (
        <div key={tag} className="row">
          <span className="k-caption muted">{languageName(tag)}</span>
          <Field label={`${label} ${tag}`} value={value} width={200} mono={false} numeric={false}
            onCommit={(v) => onSave({ ...names, [tag]: v })} />
          <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: label })} onClick={() => onSave(Object.fromEntries(rows.filter(([x]) => x !== tag)))}><CloseIcon size={14} /></button>
        </div>
      ))}
      <select className="select" value="" aria-label={t("Add a language for {name}", { name: label })}
        onChange={(e) => { if (e.target.value) onSave({ ...names, [e.target.value]: "" }); }}>
        <option value="">{t("Add language…")}</option>
        {LANGUAGE_TAGS.filter(([tag]) => !(tag in names)).map(([tag]) => <option key={tag} value={tag}>{languageName(tag)}</option>)}
      </select>
    </details>
  );
}

const num = (s: string) => Number(s.trim().replace("−", "-"));

/** Design/user readouts round to 2 decimals so interpolated values stay readable. */
const fmtCoord = (v: number) => String(Math.round(v * 100) / 100);

/** One palette colour: a swatch that opens the colour picker, and the #rrggbbaa text. */
function ColorCell({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => unknown }) {
  const ref = useRef<HTMLInputElement>(null);
  const alpha = value.length === 9 ? value.slice(7) : "ff";
  // The native "change" event fires once the picker closes (React's onChange fires while dragging).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const done = () => onCommit(el.value + alpha);
    el.addEventListener("change", done);
    return () => el.removeEventListener("change", done);
  }, [alpha, onCommit]);
  return (
    <span className="color-cell">
      <input ref={ref} type="color" className="color-swatch" aria-label={label} defaultValue={value.slice(0, 7)} key={value} />
      <Field label={label} value={value} width={96} numeric={false} onCommit={(v) => {
        const hex = v.trim().toLowerCase();
        if (!/^#([0-9a-f]{6}|[0-9a-f]{8})$/.test(hex)) { report(label); return false; }
        return onCommit(hex);
      }} />
    </span>
  );
}

let report: (label: string) => void = () => {};

/** Where number fields report input that isn't a number. */
const FieldError = createContext<(message: string) => void>(() => {});

/** A text/number input that commits on Enter or blur and reverts on Escape. */
const LINE_SPACING: { key: keyof VerticalMetrics; label: string }[] = [
  { key: "typoAscender", label: "Typo ascender" },
  { key: "typoDescender", label: "Typo descender" },
  { key: "typoLineGap", label: "Typo line gap" },
  { key: "hheaAscender", label: "hhea ascender" },
  { key: "hheaDescender", label: "hhea descender" },
  { key: "hheaLineGap", label: "hhea line gap" },
  { key: "winAscent", label: "Win ascent" },
  { key: "winDescent", label: "Win descent" },
  { key: "underlineThickness", label: "Underline thickness" },
  { key: "underlinePosition", label: "Underline position" },
];

/** Glyph swaps for one export: "Rename Glyphs" (a=b, …) and "Remove Glyphs" (a, …). */
function SwapFields({ rename, remove, onChange }: { rename?: [string, string][]; remove?: string[]; onChange: (rename: [string, string][], remove: string[]) => unknown }) {
  const report = useContext(FieldError);
  return (
    <>
      <label className="info-field" title={t("Swap glyph drawings in this export: dollar=dollar.alt gives dollar the drawing of dollar.alt")}>
        <span className="k-caption muted">{t("Rename Glyphs")}</span>
        <Field label={t("Rename Glyphs")} value={(rename ?? []).map(([a, b]) => `${a}=${b}`).join(", ")} width={200} mono={false} numeric={false} placeholder="dollar=dollar.alt"
          onCommit={(v) => {
            const pairs: [string, string][] = [];
            for (const part of v.split(/[,\n]+/).map((x) => x.trim()).filter(Boolean)) {
              const [a, b] = part.split("=").map((x) => x.trim());
              if (!a || !b) { report(t("{name}: write a swap as glyph=otherglyph.", { name: part })); return false; }
              pairs.push([a, b]);
            }
            return onChange(pairs, remove ?? []);
          }} />
      </label>
      <label className="info-field" title={t("Glyphs left out of this export, such as the alternates swapped in above. * and ? work as wildcards, such as *.ss01.")}>
        <span className="k-caption muted">{t("Remove Glyphs")}</span>
        <Field label={t("Remove Glyphs")} value={(remove ?? []).join(", ")} width={160} mono={false} numeric={false}
          onCommit={(v) => onChange(rename ?? [], v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean))} />
      </label>
    </>
  );
}

/** Name table entries, one per line in Glyphs' syntax ("0; © 2026 Me"); read on blur. */
function NameRecordsField({ records, label, onChange }: { records: NameRecord[] | undefined; label: string; onChange: (records: NameRecord[]) => void }) {
  const shown = (records ?? []).map(nameRecordText).join("\n");
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const report = useContext(FieldError);
  return (
    <label className="info-field fi-name-records" title={t("One entry per line: name ID; text. Add the platform (1 Mac, 3 Windows), or platform, encoding and language IDs, before the semicolon. IDs 1, 2, 3, 5 and 6 come from the names above.")}>
      <span className="k-caption muted">{t("Name table entries")}</span>
      <textarea className="k-code" rows={2} aria-label={label} value={text} placeholder={t("0; © 2026 Me")} spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={async () => {
          if (text === shown) return;
          try { onChange(await backend.parseNameRecords(text)); } catch (e) { report(errorMessage(e)); setText(shown); }
        }} />
    </label>
  );
}

/** An instance's naming overrides (Glyphs naming parameters), folded away by default. */
function NamingFields({ names, instance, onChange }: { names: NameOverrides | undefined; instance: string; onChange: (names: NameOverrides | undefined) => void }) {
  const n = names ?? {};
  const set = (p: Partial<NameOverrides>) => {
    const next: NameOverrides = { ...n, ...p };
    for (const k of Object.keys(next) as (keyof NameOverrides)[]) {
      const v = next[k];
      if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) delete next[k];
    }
    onChange(Object.keys(next).length ? next : undefined);
  };
  const text = (key: "postscriptFontName" | "fullName" | "compatibleFullName" | "styleMapFamilyName" | "fileName", label: string, title: string, width = 180) => (
    <label className="info-field" title={t(title)}><span className="k-caption muted">{t(label)}</span>
      <Field label={t("{field} for {name}", { field: t(label), name: instance })} value={n[key] ?? ""} width={width} mono={false} numeric={false} placeholder={t("Automatic")}
        onCommit={(v) => set({ [key]: v.trim() || undefined })} />
    </label>
  );
  const count = Object.keys(n).length;
  return (
    <details className="fi-names">
      <summary className="k-caption">{count > 0 ? t("Naming ({n} set)", { n: count }) : t("Naming")}</summary>
      <div className="fi-row">
        {text("postscriptFontName", "PostScript name", "nameID 6 and the CFF font name, e.g. MyFont-BoldItalic. ASCII, no spaces, at most 63 characters.")}
        {text("fullName", "Full name", "nameID 4, the complete name apps show, e.g. My Font Bold Italic.")}
        {text("compatibleFullName", "Compatible full name", "nameID 18, the full name older Mac apps show.")}
        {text("styleMapFamilyName", "Style map family", "nameID 1: the family this instance's Regular, Italic, Bold and Bold Italic share for style linking.")}
        {text("fileName", "File name", "The exported file's name without extension, e.g. MyFont-Bold. Characters Windows forbids become _.", 160)}
        <NameRecordsField records={n.records} label={t("Name table entries for {name}", { name: instance })} onChange={(records) => set({ records })} />
      </div>
    </details>
  );
}

/** The export-specific feature code parameters (Glyphs names), in the order offered. */
const FEATURE_PARAMETERS = ["Replace Feature", "Remove Features", "Replace Prefix", "Remove Prefixes", "Replace Class", "Remove Classes"] as const;
const FEATURE_PARAMETER_HINTS: Record<string, string> = {
  "Replace Feature": "liga;\nsub f i by f_i.alt;",
  "Remove Features": "liga, dlig",
  "Replace Prefix": "Languagesystems;\nlanguagesystem DFLT dflt;",
  "Remove Prefixes": "Languagesystems",
  "Replace Class": "Figures; one.osf two.osf",
  "Remove Classes": "Figures",
};

/** One parameter's code, edited in a text area and applied on blur. */
function FeatureCodeArea({ value, label, placeholder, onCommit }: { value: string; label: string; placeholder: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea className="k-code fi-feature-code-area" rows={3} aria-label={label} value={text} placeholder={placeholder} spellCheck={false} dir="ltr"
      onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== value) onCommit(text); }} />
  );
}

/**
 * SMO-23 · Export-specific feature code: Glyphs' Replace Feature, Remove Features,
 * Replace/Remove Prefix and Replace/Remove Class parameters for one instance or
 * variable font, applied in order to the generated and hand-written code.
 */
function FeatureCodeFields({ params, owner, onChange }: { params: CustomParameter[] | undefined; owner: string; onChange: (params: CustomParameter[] | undefined) => void }) {
  const list = params ?? [];
  const [warnings, setWarnings] = useState<string[]>([]);
  const key = JSON.stringify(list);
  useEffect(() => {
    if (list.length === 0) { setWarnings([]); return; }
    let live = true;
    backend.checkFeatureParameters(list).then((w) => { if (live) setWarnings(w); }, () => { if (live) setWarnings([]); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i: number, p: Partial<CustomParameter>) => onChange(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const on = list.filter((p) => !p.disabled).length;
  return (
    <details className="fi-names fi-feature-code" open={list.length > 0 ? true : undefined}>
      <summary className="k-caption">{list.length > 0 ? tn(on, "Feature code ({n} parameter)", "Feature code ({n} parameters)") : t("Feature code")}</summary>
      <p className="k-caption muted">{t("Change the feature code for this export only. Parameters apply in order, to the generated features and your own code.")}</p>
      {list.map((p, i) => {
        const isList = p.name.startsWith("Remove");
        const label = t("{parameter} for {name}", { parameter: t(p.name), name: owner });
        return (
          <div key={i} className="fi-row fi-feature-param">
            <select className="select" value={p.name} aria-label={t("Parameter")} onChange={(e) => set(i, { name: e.target.value })}>
              {FEATURE_PARAMETERS.map((k) => <option key={k} value={k}>{t(k)}</option>)}
            </select>
            {isList ? (
              <Field label={label} value={p.value} width={240} mono={false} numeric={false} placeholder={FEATURE_PARAMETER_HINTS[p.name]} onCommit={(v) => set(i, { value: v.trim() })} />
            ) : (
              <FeatureCodeArea value={p.value} label={label} placeholder={FEATURE_PARAMETER_HINTS[p.name] ?? ""} onCommit={(v) => set(i, { value: v })} />
            )}
            <label className="check-row" title={t("Apply this parameter when exporting")}>
              <input type="checkbox" checked={!p.disabled} aria-label={t("Use {parameter}", { parameter: t(p.name) })} onChange={(e) => set(i, { disabled: e.target.checked ? undefined : true })} />
              <span className="k-caption">{t("On")}</span>
            </label>
            <button className="icon-btn" aria-label={t("Remove {name}", { name: t(p.name) })} title={t("Remove parameter")} onClick={() => { const next = list.filter((_, j) => j !== i); onChange(next.length ? next : undefined); }}><CloseIcon size={14} /></button>
          </div>
        );
      })}
      {warnings.length > 0 && (
        <ul className="fi-feature-warnings" role="status">
          {warnings.map((w, i) => <li key={i} className="k-caption">{translateMessage(w)}</li>)}
        </ul>
      )}
      <button className="btn btn-secondary btn-sm" onClick={() => onChange([...list, { name: "Remove Features", value: "" }])}><AddIcon size={14} /> {t("Add parameter")}</button>
    </details>
  );
}

/** Glyphs filter strings shown as examples (not translated: they are code). */
const FILTER_EXAMPLES = { pre: "RoundCorner;20", post: "OffsetCurve;10;10" };

/** Glyph lists typed in a field: separated by commas or spaces. */
const nameList = (v: string) => v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
/** Filter strings typed one per line. */
const lineList = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);

/**
 * SMO-28 · Glyph processing for one export: Keep Glyphs, Decompose Glyphs (or every
 * component, for variable fonts), PreFilter, Filter and Remove Overlap off, with the
 * warnings an export would give (renames, patterns that match nothing, filters).
 */
function GlyphProcessingFields({ value, rename, remove, owner, variable, onChange }: {
  value: GlyphProcessing; rename?: [string, string][]; remove?: string[]; owner: string; variable: boolean;
  onChange: (p: Partial<GlyphProcessing>) => void;
}) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const p: GlyphProcessing = {
    keepGlyphs: value.keepGlyphs, decomposeGlyphs: value.decomposeGlyphs, decomposeComponents: value.decomposeComponents,
    preFilters: value.preFilters, filters: value.filters, keepOverlaps: value.keepOverlaps,
  };
  const key = JSON.stringify([p, rename ?? [], remove ?? []]);
  useEffect(() => {
    let live = true;
    backend.checkGlyphProcessing(rename ?? [], remove ?? [], p).then((w) => { if (live) setWarnings(w); }, () => { if (live) setWarnings([]); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (v: string[]) => (v.length ? v : undefined);
  const set = (label: string) => t("{field} for {name}", { field: t(label), name: owner });
  const count = [p.keepGlyphs?.length, p.decomposeGlyphs?.length, p.decomposeComponents, p.preFilters?.length, p.filters?.length, p.keepOverlaps].filter(Boolean).length;
  const filterHelp = t("One filter per line, as in Glyphs: RoundCorner;20, OffsetCurve;10;10, Transformations;Slant:8 or RemoveOverlap. End a line with ;include:A,B or ;exclude:A,B to choose glyphs.");
  return (
    <details className="fi-names fi-processing" open={count > 0 || warnings.length > 0 ? true : undefined}>
      <summary className="k-caption">{count > 0 ? tn(count, "Glyph processing ({n} set)", "Glyph processing ({n} set)") : t("Glyph processing")}</summary>
      <div className="fi-row">
        {!variable && (
          <label className="info-field" title={t("Only these glyphs are exported, plus .notdef. * and ? work as wildcards, such as a* or *.sc.")}>
            <span className="k-caption muted">{t("Keep Glyphs")}</span>
            <Field label={set("Keep Glyphs")} value={(p.keepGlyphs ?? []).join(", ")} width={200} mono={false} numeric={false} placeholder={t("All glyphs")}
              onCommit={(v) => onChange({ keepGlyphs: list(nameList(v)) })} />
          </label>
        )}
        <label className="info-field" title={t("Components in these glyphs become outlines. * and ? work as wildcards.")}>
          <span className="k-caption muted">{t("Decompose Glyphs")}</span>
          <Field label={set("Decompose Glyphs")} value={(p.decomposeGlyphs ?? []).join(", ")} width={200} mono={false} numeric={false}
            onCommit={(v) => onChange({ decomposeGlyphs: list(nameList(v)) })} />
        </label>
        {variable ? (
          <label className="check-row" title={t("Every component in this variable font becomes outlines (Decompose Components in Variable Font).")}>
            <input type="checkbox" checked={!!p.decomposeComponents} aria-label={t("Decompose all components in {name}", { name: owner })} onChange={(e) => onChange({ decomposeComponents: e.target.checked || undefined })} />
            <span className="k-caption">{t("Decompose all components")}</span>
          </label>
        ) : (
          <>
            <label className="info-field" title={filterHelp}>
              <span className="k-caption muted">{t("PreFilter")}</span>
              <FeatureCodeArea value={(p.preFilters ?? []).join("\n")} label={set("PreFilter")} placeholder={FILTER_EXAMPLES.pre} onCommit={(v) => onChange({ preFilters: list(lineList(v)) })} />
            </label>
            <label className="info-field" title={filterHelp}>
              <span className="k-caption muted">{t("Filter")}</span>
              <FeatureCodeArea value={(p.filters ?? []).join("\n")} label={set("Filter")} placeholder={FILTER_EXAMPLES.post} onCommit={(v) => onChange({ filters: list(lineList(v)) })} />
            </label>
            <label className="check-row" title={t("Untick to keep overlapping outlines in this instance, even when the export removes overlaps. PreFilter runs before overlaps are removed, Filter after.")}>
              <input type="checkbox" checked={!p.keepOverlaps} aria-label={t("Remove overlaps in {name}", { name: owner })} onChange={(e) => onChange({ keepOverlaps: e.target.checked ? undefined : true })} />
              <span className="k-caption">{t("Remove overlaps")}</span>
            </label>
          </>
        )}
      </div>
      {warnings.length > 0 && (
        <ul className="fi-feature-warnings" role="status">
          {warnings.map((w, i) => <li key={i} className="k-caption">{translateMessage(w)}</li>)}
        </ul>
      )}
    </details>
  );
}

/** ttfautohint's own defaults, shown as placeholders (option values, not prose). */
const TTFA_DEFAULTS = { stemWidthMode: "qsq", defaultScript: "latn", fallbackScript: "none" };

/** The gasp flags, in bit order. */
const GASP_FLAGS: [number, string, string][] = [
  [1, "Gridfit", "Snap outlines to the pixel grid (hinting) at these sizes"],
  [2, "Grayscale", "Smooth edges with grayscale at these sizes"],
  [4, "Symmetric gridfit", "ClearType: gridfit in both directions"],
  [8, "Symmetric smoothing", "ClearType: smooth in both directions"],
];

/** Editor for the gasp table ("gasp Table"): one row per size range, with its flags. */
function GaspEditor({ gasp, onApply }: { gasp: GaspRange[]; onApply: (gasp: GaspRange[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState<GaspRange[] | null>(null);
  const rows = draft ?? gasp;
  const set = (i: number, p: Partial<GaspRange>) => setDraft(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const add = () => {
    if (rows.length === 0) { setDraft([{ maxPpem: 8, flags: 2 }, { maxPpem: 65535, flags: 15 }]); return; }
    const before = rows.length > 1 ? rows[rows.length - 2].maxPpem : 0;
    const next = [...rows];
    next.splice(rows.length - 1, 0, { maxPpem: Math.min(before + 8, 65534), flags: 15 });
    setDraft(next);
  };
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
          <button className="icon-btn" aria-label={t("Remove gasp range {n}", { n: i + 1 })} onClick={() => setDraft(rows.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
        </div>
      ))}
      <div className="fi-actions">
        <button className="btn btn-secondary btn-sm" onClick={add}><AddIcon size={14} /> {t("Add range")}</button>
        <span className="spacer" />
        {draft && (
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => setDraft(null)}>{t("Discard")}</button>
            <button className="btn btn-primary btn-sm" onClick={async () => { if (await onApply(draft)) setDraft(null); }}>{t("Apply gasp table")}</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Numbers typed as a list ("50, 80") or empty; `null` when something isn't a number. */
function numberList(v: string): number[] | null {
  const parts = v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
  const nums = parts.map(Number);
  return nums.every(Number.isFinite) ? nums : null;
}

/** Font Info › Date (SMO-32): a UTC date and time with a Now button; empty means the export time. */
function DateField({ value, onCommit }: { value: string | null; onCommit: (v: string | null) => unknown }) {
  // datetime-local wants "YYYY-MM-DDTHH:MM:SS"; the stored value adds a Z.
  const shown = value ? value.replace(/Z$/, "") : "";
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = (v: string) => { if (v !== shown) onCommit(v ? `${v}Z` : null); };
  return (
    <div className="info-field fi-date" title={t("Date: when the font was made, in UTC. It goes into the head table as the creation date; empty uses the export time.")}>
      <span className="k-caption muted">{t("Date")} (UTC)</span>
      <span className="fi-date-row">
        <input type="datetime-local" step={1} className="input input-sm" aria-label={t("Date")} value={draft}
          onChange={(e) => setDraft(e.target.value)} onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") commit((e.target as HTMLInputElement).value); if (e.key === "Escape") setDraft(shown); }} />
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCommit(new Date().toISOString().slice(0, 19) + "Z")}>{t("Now")}</button>
        {value && <button type="button" className="btn btn-ghost btn-sm" aria-label={t("Clear date")} title={t("Clear date")} onClick={() => onCommit(null)}>×</button>}
      </span>
    </div>
  );
}

function Field({ value, onCommit, width = 72, mono = true, label, numeric = true, placeholder }: {
  /** Returning (a promise of) false means the value was refused: the field shows the old one again. */
  value: string | number; onCommit: (v: string) => unknown; width?: number; mono?: boolean; label: string; numeric?: boolean;
  /** Shown when empty; a numeric field with a placeholder accepts empty (meaning automatic). */
  placeholder?: string;
}) {
  const shown = String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const report = useContext(FieldError);
  const commit = (v: string) => {
    if (v === shown) return;
    // Number fields only take numbers: say so instead of sending garbage.
    if (numeric && v.trim() !== "" && !Number.isFinite(num(v))) {
      setText(shown);
      return report(t("{name}: enter a number.", { name: label }));
    }
    if (numeric && v.trim() === "" && placeholder === undefined) {
      setText(shown);
      return report(t("{name}: enter a number.", { name: label }));
    }
    Promise.resolve(onCommit(v)).then((ok) => { if (ok === false) setText(shown); }, () => setText(shown));
  };
  return (
    <input
      aria-label={label}
      className={`metric-input${mono ? "" : " text-field"}`}
      style={{ width }}
      value={text}
      placeholder={placeholder}
      inputMode={numeric ? "decimal" : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") { setText(shown); (e.target as HTMLInputElement).blur(); }
      }}
    />
  );
}

interface Props {
  /** The page shown; the app keeps it, so the workspace bar can open one. */
  group: string;
  onGroup: (group: string) => void;
  /** Goes up when a page is asked for from outside, which drops a typed filter. */
  asked: number;
  version: number;
  onChanged: (status: DocStatus) => void;
  onError: (e: unknown) => void;
  onGenerateInstances: () => void;
}

/** S10/S11 · Font Info: general info, axes, masters and instances. */
function AddOs2Param({ onAdd }: { onAdd: (p: CustomParameter) => unknown }) {
  return (
    <select className="metric-input fi-param-add" aria-label={t("Add an OS/2 parameter")} value=""
      onChange={(e) => {
        const found = OS2_PARAMS.find(([name]) => name === e.target.value);
        if (found) onAdd({ name: found[0], value: found[1] });
      }}>
      <option value="">{t("Add OS/2 parameter…")}</option>
      {OS2_PARAMS.map(([name, , label]) => <option key={name} value={name}>{t(label)}</option>)}
    </select>
  );
}

/** A list of custom parameters: name, value (checkboxes for fsType), on, remove. */
function ParamsTable({ params, onSave }: { params: CustomParameter[]; onSave: (list: CustomParameter[]) => Promise<boolean> }) {
  // Rows go through the system clipboard, so they can move to another font.
  const paste = async () => {
    try {
      const data = JSON.parse(await backend.clipboardText());
      if (data?.format !== "kernest-parameters/1" || !Array.isArray(data.parameters)) return;
      const added = data.parameters.filter((p: CustomParameter) => typeof p?.name === "string" && typeof p?.value === "string"
        && !params.some((x) => x.name === p.name && x.value === p.value));
      if (added.length) await onSave([...params, ...added]);
    } catch {
      // Nothing to paste.
    }
  };
  return (
    <div className="fi-params" role="table" aria-label={t("Custom parameters")}>
      <div className="row">
        <button type="button" className="btn btn-link btn-sm" disabled={!params.length} onClick={() => navigator.clipboard.writeText(JSON.stringify({ format: "kernest-parameters/1", parameters: params }))}>{t("Copy parameters")}</button>
        <button type="button" className="btn btn-link btn-sm" onClick={paste}>{t("Paste parameters")}</button>
      </div>
      <div className="fi-params-row fi-params-head" role="row">
        <span className="k-caption muted" role="columnheader">{t("Property")}</span>
        <span className="k-caption muted" role="columnheader">{t("Value")}</span>
        <span className="k-caption muted" role="columnheader">{t("On")}</span>
        <span />
      </div>
      {params.map((p, i) => {
        const save = (patch: Partial<CustomParameter>) => onSave(params.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        return (
          <div key={`${i}:${p.name}`} className="fi-params-row" role="row">
            <Field label={t("Parameter name")} value={p.name} width={220} mono={false} numeric={false} onCommit={(v) => save({ name: v })} />
            {p.name === "fsType" ? (
              <div className="fi-fstype" role="group" aria-label={t("{name} value", { name: p.name })}>
                {FS_TYPE_BITS.map(([bit, label]) => (
                  <label key={bit} className="check-row">
                    <input type="checkbox" checked={fsTypeBits(p.value).includes(bit)} onChange={(e) => save({ value: toggleFsType(p.value, bit, e.target.checked) })} />
                    <span className="k-caption">{t(label)}</span>
                  </label>
                ))}
                {fsTypeBits(p.value).length === 0 && <span className="k-caption muted">{t("Installable (no restrictions)")}</span>}
              </div>
            ) : (
              <textarea className="metric-input fi-param-value" aria-label={t("{name} value", { name: p.name })} defaultValue={p.value} key={p.value} rows={Math.min(6, p.value.split("\n").length)}
                onBlur={(e) => { const el = e.currentTarget; const v = el.value; if (v !== p.value) save({ value: v }).then((ok) => { if (!ok) el.value = p.value; }); }} />
            )}
            <input type="checkbox" checked={!p.disabled} aria-label={t("Use {name}", { name: p.name })} onChange={(e) => save({ disabled: !e.target.checked })} />
            <button className="icon-btn" aria-label={t("Remove {name}", { name: p.name })} title={t("Remove parameter")}
              onClick={() => onSave(params.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
          </div>
        );
      })}
    </div>
  );
}

/** SMO-169 · An instance's own OS/2 and post parameters, folded like its feature code. */
function InstanceParamsFields({ params, onChange }: { params: CustomParameter[] | undefined; onChange: (list: CustomParameter[]) => void }) {
  const list = params ?? [];
  const on = list.filter((p) => !p.disabled).length;
  const save = async (next: CustomParameter[]) => { onChange(next); return true; };
  return (
    <details className="fi-names fi-instance-params" open={list.length > 0 ? true : undefined}>
      <summary className="k-caption">{list.length > 0 ? tn(on, "Instance parameters ({n} parameter)", "Instance parameters ({n} parameters)") : t("Instance parameters")}</summary>
      <p className="k-caption muted">{t("Parameters for this instance's static fonts only. Its OS/2 values win over the master's and the font's; variable fonts don't use them.")}</p>
      <ParamsTable params={list} onSave={save} />
      <div className="fi-row">
        <AddOs2Param onAdd={(p) => onChange([...list, p])} />
        {/* Layered colour fonts: this instance gets all the layers in one font. */}
        <select className="metric-input fi-param-add" aria-label={t("Add an export switch")} value=""
          onChange={(e) => { if (e.target.value) onChange([...list, { name: e.target.value, value: "1" }]); }}>
          <option value="">{t("Add export switch…")}</option>
          <option value="Color Layers to SVG">{t("Color Layers to SVG")}</option>
          <option value="Color Layers to COLR">{t("Color Layers to COLR")}</option>
        </select>
      </div>
    </details>
  );
}

const DELTA_SIZES = Array.from({ length: 41 }, (_, i) => i + 8);

/** A delta key's numbers, so keys written differently still match. */
const keyNumbers = (key: string) => {
  const n = key.replace(/[{}]/g, "").split(",").map(Number);
  while (n.length < 6) n.push(0);
  return n.join(",");
};

/** Rounds one zone or stem up or down at single sizes, per master (SMO-498). */
function TtDeltaDialog({ name, masters, deltas, onChange, onClose }: {
  name: string; masters: MasterView[]; deltas: TtDeltas; onChange: (deltas: TtDeltas) => unknown; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const keyOf = (m: MasterView) => {
    const want = keyNumbers(m.deltaKey ?? "");
    return Object.keys(deltas).find((k) => keyNumbers(k) === want) ?? m.deltaKey ?? "";
  };
  const sizes = [...new Set([...DELTA_SIZES, ...Object.values(deltas).flatMap((d) => Object.keys(d).map(Number))])].sort((a, b) => a - b);
  const cycle = (m: MasterView, ppem: number) => {
    const key = keyOf(m);
    const column = { ...deltas[key] };
    const step = column[ppem] ?? 0;
    const next = step === 0 ? 8 : step > 0 ? -8 : 0;
    if (next) column[ppem] = next;
    else delete column[ppem];
    const all = { ...deltas, [key]: column };
    if (!Object.keys(column).length) delete all[key];
    onChange(all);
  };
  return (
    <div className="scrim" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <dialog open className="dialog tt-delta-dialog dialog-native" aria-modal="true" aria-labelledby="tt-delta-title">
        <header className="dialog-header">
          <h2 id="tt-delta-title" className="k-subtitle">{t("Deltas of {name}", { name })}</h2>
          <span className="spacer" />
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body tt-delta-body">
          <p className="k-caption muted">{t("Click a size to round up, round down, or leave it. A delta moves by one pixel at that size only.")}</p>
          <table className="tt-delta-table">
            <thead>
              <tr>
                <th scope="col">{t("Size (px)")}</th>
                {masters.map((m) => <th key={m.id} scope="col">{m.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {sizes.map((ppem) => (
                <tr key={ppem}>
                  <th scope="row">{ppem}</th>
                  {masters.map((m) => {
                    const step = deltas[keyOf(m)]?.[ppem] ?? 0;
                    const state = step > 0 ? t("round up") : step < 0 ? t("round down") : t("no change");
                    return (
                      <td key={m.id}>
                        <button type="button" className={`btn btn-secondary btn-sm tt-delta-cell${step ? " set" : ""}`} aria-label={t("{master}, {size} px: {state}", { master: m.name, size: ppem, state })} title={state} onClick={() => cycle(m, ppem)}>
                          {step > 0 ? "↑" : step < 0 ? "↓" : "·"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </dialog>
    </div>
  );
}

/** The deltas button and glyph filter a zone or stem has in the main master. */
function TtExtras({ name, masters, item, onChange }: {
  name: string; masters: MasterView[]; item: TtZone | TtStem; onChange: (patch: { deltas?: TtDeltas; filter?: string | null }) => unknown;
}) {
  const [open, setOpen] = useState(false);
  const set = Object.keys(item.deltas ?? {}).length > 0;
  return (
    <>
      <button type="button" className={`btn btn-secondary btn-sm${set ? " tt-has-delta" : ""}`} aria-label={t("Deltas of {name}", { name })} onClick={() => setOpen(true)}>
        {set ? `${t("Deltas")} •` : t("Deltas")}
      </button>
      <ScopeFields filter={item.filter ?? ""} label={name} onChange={(filter) => onChange({ filter: filter || null })} />
      {open && <TtDeltaDialog name={name} masters={masters} deltas={item.deltas ?? {}} onChange={(deltas) => onChange({ deltas })} onClose={() => setOpen(false)} />}
    </>
  );
}

const freeName = (names: string[], make: (n: number) => string) => {
  let n = names.length + 1;
  while (names.includes(make(n))) n++;
  return make(n);
};

/** The TTFZones list of one master, or the font's family zones (`masterId` ""). */
function TtZoneEditor({ masterId, zones, extras, masters, apply }: {
  masterId: string; zones: TtZone[] | null | undefined; extras: boolean; masters: MasterView[]; apply: (task: () => Promise<FontInfo>) => unknown;
}) {
  const save = (list: TtZone[] | null) => apply(() => backend.setTtZones(masterId, list));
  const list = zones ?? [];
  const change = (i: number, patch: Partial<TtZone>) => {
    const before = list[i].name;
    // Zones aligned to a renamed one follow its new name.
    save(list.map((z, j) => (j === i ? { ...z, ...patch } : patch.name && z.align === before ? { ...z, align: patch.name } : z)));
  };
  return (
    <>
      <div className="fi-hint-rows">
        {list.map((z, i) => (
          <div key={i} className="fi-hint-row tt-row">
            <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
              <Field label={t("TrueType zone name")} value={z.name} width={120} mono={false} numeric={false} onCommit={(v) => change(i, { name: v.trim() })} />
            </label>
            <label className="info-field"><span className="k-caption muted">{t("Position")}</span>
              <Field label={t("TrueType zone position")} value={z.position} onCommit={(v) => change(i, { position: num(v) })} />
            </label>
            <label className="info-field"><span className="k-caption muted">{t("Size")}</span>
              <Field label={t("TrueType zone size")} value={z.size} onCommit={(v) => change(i, { size: num(v) })} />
            </label>
            {masterId !== "" && (
              <label className="info-field"><span className="k-caption muted">{t("Align")}</span>
                <select className="select" value={z.align ?? ""} aria-label={t("Align {name} to", { name: z.name })} onChange={(e) => change(i, { align: e.target.value || null })}>
                  <option value="">{t("No alignment")}</option>
                  {list.filter((x) => x.name !== z.name).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                </select>
              </label>
            )}
            {extras && <TtExtras name={z.name} masters={masters} item={z} onChange={(patch) => change(i, patch)} />}
            <button className="icon-btn" aria-label={t("Remove zone")} title={t("Remove zone")} onClick={() => save(list.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
          </div>
        ))}
      </div>
      <div className="fi-row">
        <button className="btn btn-secondary btn-sm" onClick={() => save([...list, { name: freeName(list.map((z) => z.name), (n) => t("Zone {n}", { n })), position: 0, size: 10 }])}>
          <AddIcon size={14} /> {t("Add TrueType zone")}
        </button>
        {masterId !== "" && (
          <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.ttFromPostscript(masterId, false))}>{t("Get PostScript zones")}</button>
        )}
        {zones && <button className="btn btn-secondary btn-sm" onClick={() => save(null)}>{t("Remove TrueType zones")}</button>}
      </div>
    </>
  );
}

/** The TTFStems list of one master. */
function TtStemEditor({ masterId, stems, extras, masters, apply }: {
  masterId: string; stems: TtStem[] | null | undefined; extras: boolean; masters: MasterView[]; apply: (task: () => Promise<FontInfo>) => unknown;
}) {
  const save = (list: TtStem[] | null) => apply(() => backend.setTtStems(masterId, list));
  const list = stems ?? [];
  const change = (i: number, patch: Partial<TtStem>) => save(list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <>
      <div className="fi-hint-rows">
        {list.map((s, i) => (
          <div key={i} className="fi-hint-row tt-row">
            <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
              <Field label={t("TrueType stem name")} value={s.name} width={120} mono={false} numeric={false} onCommit={(v) => change(i, { name: v.trim() })} />
            </label>
            <label className="info-field"><span className="k-caption muted">{t("Direction")}</span>
              <select className="select" value={s.horizontal ? "h" : "v"} aria-label={t("Direction of {name}", { name: s.name })} onChange={(e) => change(i, { horizontal: e.target.value === "h" })}>
                <option value="h">{t("Horizontal")}</option>
                <option value="v">{t("Vertical")}</option>
              </select>
            </label>
            <label className="info-field"><span className="k-caption muted">{t("Width")}</span>
              <Field label={t("TrueType stem width")} value={s.width} onCommit={(v) => change(i, { width: num(v) })} />
            </label>
            {extras && <TtExtras name={s.name} masters={masters} item={s} onChange={(patch) => change(i, patch)} />}
            <button className="icon-btn" aria-label={t("Remove stem")} title={t("Remove stem")} onClick={() => save(list.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
          </div>
        ))}
      </div>
      <div className="fi-row">
        <button className="btn btn-secondary btn-sm" onClick={() => save([...list, { name: freeName(list.map((s) => s.name), (n) => t("Stem {n}", { n })), horizontal: true, width: 80 }])}>
          <AddIcon size={14} /> {t("Add TrueType stem")}
        </button>
        <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.ttFromPostscript(masterId, true))}>{t("Get PostScript stems")}</button>
        {stems && <button className="btn btn-secondary btn-sm" onClick={() => save(null)}>{t("Remove TrueType stems")}</button>}
      </div>
    </>
  );
}

/** Font-wide TrueType hinting parameters (Handbook 14.5). */
const MAIN_MASTER_PARAMETER = "Get Hints From Master";
const TT_NUMBERS = [
  ["TTFOvershootSuppressionBelowPPM", "Flatten overshoots below (px)", ""],
  ["TTZoneRoundingThreshold", "Zone rounding threshold (px)", "0.09375"],
  ["TTMinimumDistance", "Minimum stem distance (px)", ""],
  ["TTFBlueFuzz", "TrueType blue fuzz (units)", "1"],
  ["TTFFamilyZonesThreshold", "Family zones up to (px)", ""],
] as const;
const TT_SWITCHES = [
  ["Export TrueType Hints", "Export TrueType hints", true],
  ["Ignore Vertical Hints", "Ignore vertical stem hints", false],
  ["TTFDontPreserveDiagonals", "Don’t preserve diagonal angles", false],
] as const;

function TtSettings({ params, masters, onSave }: { params: CustomParameter[]; masters: MasterView[]; onSave: (list: CustomParameter[]) => unknown }) {
  const read = (name: string) => params.find((p) => p.name === name && !p.disabled)?.value.replace(/^"|"$/g, "");
  const write = (name: string, value: string | null) =>
    onSave([...params.filter((p) => p.name !== name), ...(value === null ? [] : [{ name, value }])]);
  return (
    <>
      <div className="fi-row tt-settings">
        {TT_NUMBERS.map(([name, en, usual]) => { const label = t(en); return (
          <label key={name} className="info-field" title={name}><span className="k-caption muted">{label}</span>
            <Field label={label} value={read(name) ?? ""} width={150} placeholder={usual || t("Off")} onCommit={(v) => write(name, v.trim() === "" ? null : String(num(v)))} />
          </label>
        ); })}
        <label className="info-field" title={MAIN_MASTER_PARAMETER}><span className="k-caption muted">{t("Take manual hints from")}</span>
          <select className="select" value={read("Get Hints From Master") ?? ""} aria-label={t("Take manual hints from")} onChange={(e) => write("Get Hints From Master", e.target.value || null)}>
            <option value="">{t("Each style’s master")}</option>
            {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </div>
      {TT_SWITCHES.map(([name, en, usual]) => (
        <label key={name} className="check-row" title={name}>
          <input type="checkbox" checked={read(name) === undefined ? usual : read(name) !== "0"} onChange={(e) => write(name, e.target.checked === usual ? null : e.target.checked ? "1" : "0")} />
          <span className="k-body">{t(en)}</span>
        </label>
      ))}
    </>
  );
}

export function FontInfoView({ version, group, onGroup: setGroup, asked, onChanged, onError, onGenerateInstances }: Props) {
  const simple = useSimpleMode();
  const [picked, setPicked] = useState(0);
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [settingsFilter, setSettingsFilter] = useState("");
  // Adjusted while rendering, so the page asked for never shows filtered first.
  const [answered, setAnswered] = useState(asked);
  if (asked !== answered) { setAnswered(asked); setSettingsFilter(""); }
  const [notesPreview, setNotesPreview] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Filter settings: every section whose labels or values mention the text, across all groups.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const q = settingsFilter.trim().toLowerCase();
    for (const el of root.querySelectorAll<HTMLElement>("[data-group]")) {
      if (!q) { el.hidden = false; continue; }
      const values = [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].map((i) => i.value).join(" ");
      el.hidden = !`${el.textContent ?? ""} ${values}`.toLowerCase().includes(q);
    }
  });
  // Drafts while editing axes or instances. A ref mirrors them so commits that land
  // in the same instant (blur, then click Apply) always build on the latest draft.
  const [axes, setAxesState] = useState<Axis[] | null>(null);
  const [together, setTogether] = useState(false);
  const [instances, setInstState] = useState<Instance[] | null>(null);
  const [variableFonts, setVfState] = useState<VariableFontSetting[] | null>(null);
  const drafts = useRef<{ axes: Axis[] | null; instances: Instance[] | null; variableFonts: VariableFontSetting[] | null }>({ axes: null, instances: null, variableFonts: null });
  const setAxes = (v: Axis[] | null) => { drafts.current.axes = v; setAxesState(v); };
  const setInstances = (v: Instance[] | null) => { drafts.current.instances = v; setInstState(v); };
  const setVariableFonts = (v: VariableFontSetting[] | null) => { drafts.current.variableFonts = v; setVfState(v); };
  // The style being dragged in the list.
  const draggedInstance = useRef<number | null>(null);
  const [adding, setAdding] = useState<{ name: string; copyFrom: string; location: Location } | null>(null);
  // The "Add from font…" dialog: a picked source and its per-master compatibility report.
  const [foreign, setForeign] = useState<{ path: string; previews: ForeignMasterPreview[] } | null>(null);
  // A draft of the glyph-order text; null means "show the saved order, not editing".
  const [orderText, setOrderText] = useState<string | null>(null);
  // The axis tag whose avar map editor is expanded (one at a time); null = none.
  const [mapOpen, setMapOpen] = useState<string | null>(null);
  // The axis tag whose STAT value-label editor is expanded (one at a time); null = none.
  const [labelsOpen, setLabelsOpen] = useState<string | null>(null);
  // The master hinting editor that is expanded: "<master id>:zones" or ":stems"; null = none.

  const reload = useCallback(() => backend.fontInfo().then((i) => { setInfo(i); }, onError), [onError]);
  useEffect(() => { reload(); }, [reload, version]);

  const apply = async (task: () => Promise<FontInfo>) => {
    try {
      const next = await task();
      setInfo(next);
      onChanged(next.status);
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };

  report = (label) => onError(t("{name}: enter a colour such as #ff8800.", { name: label }));
  if (!info) return <div className="fontinfo"><div className="editor-loading"><p className="k-caption muted">{t("Loading Font settings…")}</p><progress className="busy-bar" aria-label={t("Loading Font settings…")} /></div></div>;

  const axesDraft = axes ?? info.axes;
  const curAxes = () => drafts.current.axes ?? info.axes;
  const curInst = () => drafts.current.instances ?? info.instances;
  const instDraft = instances ?? info.instances;
  const curVf = () => drafts.current.variableFonts ?? info.variableFonts;
  const vfDraft = variableFonts ?? info.variableFonts;
  const locFields = (loc: Location, onChange: (loc: Location) => void, prefix: string) =>
    info.axes.map((a) => {
      // Locations are design-space; the fallback is the mapped design default, not the user one.
      const design = loc[a.tag] ?? designBounds(a)[1];
      return (
        <label key={a.tag} className="info-field">
          <span className="k-caption muted">{a.tag}</span>
          <Field label={`${prefix} ${a.name}`} value={design} onCommit={(v) => onChange({ ...loc, [a.tag]: num(v) })} />
          {hasMap(a) && <span className="k-caption muted axis-user">{t("user {value}", { value: fmtCoord(designToUser(a, design)) })}</span>}
        </label>
      );
    });
  const updateMaster = (m: MasterView, patch: Partial<{ name: string; location: Location; metrics: Metrics }>) =>
    apply(() => backend.updateMaster(m.id, patch.name ?? m.name, patch.location ?? m.location, patch.metrics ?? m.metrics));

  const openForeign = async () => {
    const path = await pickFontSource(pickMasterSource);
    if (!path) return;
    try {
      const previews = await backend.previewForeignMasters(path);
      setForeign({ path, previews });
    } catch (e) { onError(e); }
  };
  // Each master is its own undoable step. Show progress as they land; if one fails,
  // refresh so the masters already added are visible, then let the dialog report it.
  const addForeign = async (selection: { masterId: string; name: string; location: Location }[]) => {
    if (!foreign) return;
    try {
      for (const s of selection) {
        const r = await backend.addMasterFrom(foreign.path, s.masterId, s.name, s.location);
        setInfo(r.info);
        onChanged(r.info.status);
      }
      setForeign(null);
    } catch (e) {
      reload();
      throw e;
    }
  };

  const counts: Partial<Record<string, number>> = {
    axes: info.axes.length,
    masters: info.masters.length,
    exports: info.instances.length + info.variableFonts.length,
    params: info.customParameters.length,
  };

  return (
    <FieldError.Provider value={onError}>
    <div className="fontinfo">
      <nav className="fi-nav" aria-label={t("Font settings sections")}>
        <h1 className="fi-title">{t("Font settings")}</h1>
        <label className="search fi-filter">
          <SearchIcon />
          <input placeholder={t("Filter settings")} value={settingsFilter} onChange={(e) => setSettingsFilter(e.target.value)} aria-label={t("Filter settings")} />
        </label>
        {infoGroups().map(({ id, label }) => ({ id, label, count: counts[id] })).filter(({ id, count }) => !(simple && id === "params" && !count)).map(({ id, label, count }) => (
          <button key={id} type="button" className={`list-item${group === id && !settingsFilter.trim() ? " is-selected" : ""}`} aria-current={group === id ? "page" : undefined}
            onClick={() => { setGroup(id); setSettingsFilter(""); scrollRef.current?.scrollTo({ top: 0 }); }}>
            <span>{label}</span>
            {count ? <span className="list-meta">{count}</span> : null}
          </button>
        ))}
      </nav>
      <div className="fontinfo-scroll" ref={scrollRef} data-show={settingsFilter.trim() ? "all" : group}>
        {(info.warnings.length > 0 || info.incompatible > 0) && (
          <div className="fi-warnings" role="status">
            {info.warnings.map((w) => <p key={w} className="notice notice-warning k-label">⚠ {translateMessage(w)}</p>)}
            {info.incompatible > 0 && (
              <p className="notice notice-warning k-label">⚠ {tn(info.incompatible, "{n} glyph can't be interpolated. See the Incompatible filter in the Glyphs tab.", "{n} glyphs can't be interpolated. See the Incompatible filter in the Glyphs tab.")}</p>
            )}
          </div>
        )}

        <section className="fi-section" data-group="general" aria-labelledby="fi-general">
          <h2 id="fi-general" className="k-subtitle">{t("General")}</h2>
          <p className="k-caption muted">{t("Names and numbers that go into the exported font.")}</p>
          <div className="fi-row fi-row-top">
            <label className="info-field"><span className="k-caption muted">{t("Family name")}</span>
              <Field label={t("Family name")} value={info.familyName} width={260} mono={false} numeric={false}
                onCommit={(v) => apply(() => backend.setFontInfo(v, info.unitsPerEm, info.versionMajor, info.versionMinor))} />
              <LocalizedFamily names={info.localizedFamilyNames ?? {}} onSave={(names) => apply(() => backend.setLocalizedFamilyNames(names))} />
            </label>
            <label className="info-field"><span className="k-caption muted">{t("Units per em")}</span>
              <Field label={t("Units per em")} value={info.unitsPerEm} onCommit={(v) => {
                const upm = num(v);
                if (!Number.isInteger(upm) || upm < 16 || upm > 16384) { onError(t("Units per em must be a whole number between 16 and 16384.")); return false; }
                return apply(() => backend.setFontInfo(info.familyName, upm, info.versionMajor, info.versionMinor));
              }} />
              <span className="k-caption muted" title={t("Outlines, metrics and kerning are scaled with it. You can undo this.")}>{t("Scale the font to")}</span>
              <Field label={t("Scale the font to")} value="" width={72} placeholder="2000" onCommit={(v) => (v.trim() ? apply(() => backend.scaleUpm(Math.round(num(v)))) : undefined)} />
              </label>
            <DateField value={info.date ?? null} onCommit={(v) => apply(() => backend.setFontDate(v))} />
            <label className="info-field"><span className="k-caption muted">{t("Version")}</span>
              <Field label={t("Version")} value={`${info.versionMajor}.${String(info.versionMinor).padStart(3, "0")}`} numeric={false}
                onCommit={(v) => {
                  const m = v.trim().match(/^(\d+)(?:\.(\d+))?$/);
                  if (!m) { onError(t("Write the version as major.minor, e.g. 1.002.")); return false; }
                  return apply(() => backend.setFontInfo(info.familyName, info.unitsPerEm, Number(m[1]), Number(m[2] ?? 0)));
                }} />
            </label>
          </div>
          <h3 className="k-body-strong fi-group">{t("Credits and licence")}</h3>
          <div className="fi-grid">
            {([
              ["designer", "Designer", 200],
              ["designerUrl", "Designer URL", 240],
              ["manufacturer", "Manufacturer", 200],
              ["manufacturerUrl", "Manufacturer URL", 240],
              ["copyright", "Copyright", 280],
              ["vendorId", "Vendor ID", 96],
              ["license", "License", 280],
              ["licenseUrl", "License URL", 240],
              ["trademark", "Trademark", 240],
            ] as const).map(([key, en, width]) => { const label = t(en); return (
              <label key={key} className="info-field"><span className="k-caption muted">{label}</span>
                <Field label={label} value={info.names[key]} width={width} mono={false} numeric={false}
                  onCommit={(v) => apply(() => backend.setFontNames({ ...info.names, [key]: v }))} />
                {NAME_IDS[key] !== undefined && <Localized id={NAME_IDS[key]} label={label} params={info.customParameters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />}
              </label>
            ); })}
          </div>
        </section>

        <section className="fi-section" data-group="general" aria-labelledby="fi-texts">
          <h2 id="fi-texts" className="k-subtitle">{t("Description and sample")}</h2>
          <div className="fi-grid is-single">
            {([
              ["description", "Description", 320],
              ["sampleText", "Sample text", 320],
            ] as const).map(([key, en, width]) => { const label = t(en); return (
              <label key={key} className="info-field"><span className="k-caption muted">{label}</span>
                <Field label={label} value={info.names[key]} width={width} mono={false} numeric={false}
                  onCommit={(v) => apply(() => backend.setFontNames({ ...info.names, [key]: v }))} />
                {NAME_IDS[key] !== undefined && <Localized id={NAME_IDS[key]} label={label} params={info.customParameters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />}
              </label>
            ); })}
          </div>
          <p className="k-caption muted">{t("These names go into the exported font's name table. Leave a field empty to leave it out.")}</p>
          <details className="fi-tokens">
            <summary className="k-caption">{t("Text tokens")}</summary>
            <p className="k-caption muted">{t("Write a token in any of these fields, or in a Name Table Entry parameter, and the export fills it in for each font. Tokens it doesn't know stay as written, and the export says so. For example:")} <code>{"© {{{year}}} {{{familyName}}}"}</code></p>
            <dl className="fi-token-list">
              {TEXT_TOKENS.map(([token, help]) => (
                <div key={token}>
                  <dt><code>{`{{{${token}}}}`}</code></dt>
                  <dd className="k-caption muted">{t(help)}</dd>
                </div>
              ))}
            </dl>
          </details>
        </section>

        {(!simple || !!info.cid) && <CidSection info={info} apply={apply} />}

        <section className="fi-section" data-group="axes" aria-labelledby="fi-axes">
          <div className="fi-head">
            <h2 id="fi-axes" className="k-subtitle">{t("Axes")}</h2>
            <span className="spacer" />
            <select className="select" value="" aria-label={t("Add axis")} onChange={(e) => {
              const p = e.target.value === "custom" ? { name: t("Custom"), tag: "XXXX", min: 0, default: 0, max: 100 } : AXIS_PRESETS.find((a) => a.tag === e.target.value);
              if (p) setAxes([...curAxes(), { ...p, name: t(p.name) }]);
            }}>
              <option value="">{t("Add axis…")}</option>
              {AXIS_PRESETS.filter((p) => !axesDraft.some((a) => a.tag === p.tag)).map((p) => <option key={p.tag} value={p.tag}>{t(p.name)} ({p.tag})</option>)}
              <option value="custom">{t("Custom axis")}</option>
            </select>
          </div>
          {axesDraft.length === 0 ? (
            <p className="k-caption muted">{t("No axes. Add one to make a variable family with several masters.")}</p>
          ) : (
            <table className="fi-table">
              <thead><tr><th>{t("Name")}</th><th>{t("Tag")}</th><th className="num">{t("Minimum")}</th><th className="num">{t("Default")}</th><th className="num">{t("Maximum")}</th><th aria-label={t("Actions")} /></tr></thead>
              <tbody>
                {axesDraft.map((a, i) => {
                  const set = (patch: Partial<Axis>) => setAxes(curAxes().map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  const pts = a.map ?? [];
                  // Points stay sorted by user value; an empty list clears the map (user == design).
                  const setMap = (next: [number, number][]) => {
                    const sorted = [...next].sort((p, q) => p[0] - q[0]);
                    set({ map: sorted.length ? sorted : undefined });
                  };
                  const addPoint = () => {
                    if (pts.length === 0) {
                      // Seed the identity extremes so the axis can be bent at the default right away.
                      const seed: [number, number][] = [[a.min, a.min], [a.default, a.default], [a.max, a.max]];
                      setMap(seed.filter((p, k) => k === 0 || p[0] !== seed[k - 1][0]));
                      return;
                    }
                    // Insert on the current curve at the midpoint of the widest user gap, so no duplicate.
                    let at = 0;
                    let gap = 0;
                    for (let k = 0; k < pts.length - 1; k++) {
                      const g = pts[k + 1][0] - pts[k][0];
                      if (g > gap) { gap = g; at = k; }
                    }
                    if (gap <= 0) return;
                    const u = (pts[at][0] + pts[at + 1][0]) / 2;
                    const next = [...pts];
                    next.splice(at + 1, 0, [u, userToDesign(a, u)]);
                    setMap(next);
                  };
                  const labels = a.labels ?? [];
                  // An empty list clears the labels (the axis has no named values).
                  const setLabels = (next: AxisValue[]) => set({ labels: next.length ? next : undefined });
                  const patchLabel = (j: number, p: Partial<AxisValue>) => setLabels(labels.map((l, k) => (k === j ? { ...l, ...p } : l)));
                  const addLabel = () => setLabels([...labels, { name: "", value: a.default }]);
                  const optNum = (v: string) => (v.trim() === "" ? undefined : num(v));
                  const open = mapOpen === a.tag;
                  const labelsExpanded = labelsOpen === a.tag;
                  return (
                    <Fragment key={i}>
                      <tr>
                        <td><Field label={t("Axis name")} value={a.name} width={160} mono={false} numeric={false} onCommit={(v) => set({ name: v })} /></td>
                        <td><Field label={t("Axis tag")} value={a.tag} width={64} numeric={false} onCommit={(v) => set({ tag: v.trim() })} /></td>
                        <td className="num"><Field label={t("Minimum")} value={a.min} onCommit={(v) => set({ min: num(v) })} /></td>
                        <td className="num"><Field label={t("Default")} value={a.default} onCommit={(v) => set({ default: num(v) })} /></td>
                        <td className="num"><Field label={t("Maximum")} value={a.max} onCommit={(v) => set({ max: num(v) })} /></td>
                        <td className="fi-axis-actions">
                          <button className={`btn btn-sm ${hasMap(a) ? "btn-primary" : "btn-secondary"}`} aria-expanded={open}
                            title={t("Map user values to design values")} onClick={() => setMapOpen(open ? null : a.tag)}>
                            {hasMap(a) ? tn(pts.length, "{n} point", "{n} points") : t("Mapping")}
                          </button>
                          <button className={`btn btn-sm ${labels.length ? "btn-primary" : "btn-secondary"}`} aria-expanded={labelsExpanded}
                            title={t("Name the values on this axis")} onClick={() => setLabelsOpen(labelsExpanded ? null : a.tag)}>
                            {labels.length ? tn(labels.length, "{n} value", "{n} values") : t("Values")}
                          </button>
                          <label className="check-row" title={t("Apps don't list this axis among their sliders")}>
                            <input type="checkbox" checked={!!a.hidden} onChange={(e) => set({ hidden: e.target.checked || undefined })} />
                            <span className="k-caption">{t("Hidden")}</span>
                          </label>
                          <button className="icon-btn" aria-label={t("Remove {name}", { name: a.name })} title={t("Remove axis")} onClick={() => setAxes(curAxes().filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="fi-axis-map">
                          <td colSpan={6}>
                            <div className="axis-map">
                              <p className="k-caption muted">{t("Apps use user values; masters use design values. Add points to map one to the other.")}</p>
                              <div className="axis-map-points">
                                {pts.map(([u, d], j) => (
                                  <div key={j} className="axis-map-point">
                                    <label className="info-field"><span className="k-caption muted">{t("User")}</span>
                                      <Field label={t("User value")} value={u} onCommit={(v) => setMap(pts.map((p, k): [number, number] => (k === j ? [num(v), p[1]] : p)))} />
                                    </label>
                                    <label className="info-field"><span className="k-caption muted">{t("Design")}</span>
                                      <Field label={t("Design value")} value={d} onCommit={(v) => setMap(pts.map((p, k): [number, number] => (k === j ? [p[0], num(v)] : p)))} />
                                    </label>
                                    <button className="icon-btn" aria-label={t("Remove point")} title={t("Remove point")} onClick={() => setMap(pts.filter((_, k) => k !== j))}><CloseIcon size={14} /></button>
                                  </div>
                                ))}
                              </div>
                              <button className="btn btn-secondary btn-sm" onClick={addPoint}><AddIcon size={14} /> {t("Add point")}</button>
                            </div>
                          </td>
                        </tr>
                      )}
                      {labelsExpanded && (
                        <tr className="fi-axis-map">
                          <td colSpan={6}>
                            <div className="axis-map">
                              <p className="k-caption muted">{t("Apps show these names for the styles at each position on the axis. Values are user values.")}</p>
                              <div className="axis-labels">
                                {labels.map((l, j) => (
                                  <div key={j} className="axis-label">
                                    <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                                      <Field label={t("Value name")} value={l.name} width={120} mono={false} numeric={false} onCommit={(v) => patchLabel(j, { name: v })} />
                                    </label>
                                    <label className="info-field"><span className="k-caption muted">{t("Value")}</span>
                                      <Field label={t("User value")} value={l.value} onCommit={(v) => patchLabel(j, { value: num(v) })} />
                                    </label>
                                    <label className="info-field"><span className="k-caption muted">{t("Range from")}</span>
                                      <Field label={t("Range from")} value={l.min ?? ""} placeholder={t("none")} onCommit={(v) => patchLabel(j, { min: optNum(v) })} />
                                    </label>
                                    <label className="info-field"><span className="k-caption muted">{t("Range to")}</span>
                                      <Field label={t("Range to")} value={l.max ?? ""} placeholder={t("none")} onCommit={(v) => patchLabel(j, { max: optNum(v) })} />
                                    </label>
                                    <label className="info-field"><span className="k-caption muted">{t("Linked value")}</span>
                                      <Field label={t("Linked value")} value={l.linkedValue ?? ""} placeholder={t("none")} onCommit={(v) => patchLabel(j, { linkedValue: optNum(v) })} />
                                    </label>
                                    <label className="check-row" title={t("Apps may leave this name out of a style name, like Regular.")}>
                                      <input type="checkbox" checked={l.elidable === true} aria-label={t("Elidable")} onChange={(e) => patchLabel(j, { elidable: e.target.checked })} />
                                      <span className="k-caption">{t("Elidable")}</span>
                                    </label>
                                    <button className="icon-btn" aria-label={t("Remove value")} title={t("Remove value")} onClick={() => setLabels(labels.filter((_, k) => k !== j))}><CloseIcon size={14} /></button>
                                  </div>
                                ))}
                              </div>
                              <button className="btn btn-secondary btn-sm" onClick={addLabel}><AddIcon size={14} /> {t("Add value")}</button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          {axes && (
            <div className="fi-actions">
              <span className="k-caption muted">{t("Axis changes apply to all masters and instances.")}</span>
              <span className="spacer" />
              <button className="btn btn-secondary btn-sm" onClick={() => setAxes(null)}>{t("Discard")}</button>
              <button className="btn btn-primary btn-sm" onClick={async () => {
                const a = drafts.current.axes;
                if (!a) return;
                // Removing an axis also changes masters, instances and layers: say so first.
                const removed = info.axes.filter((old) => !a.some((x) => x.tag === old.tag));
                if (removed.length) {
                  const names = removed.map((x) => x.name).join(", ");
                  const message = (
                    removed.length === 1
                      ? t("Remove {names}?\n\nMasters and instances lose their position on this axis, and intermediate and alternate layers that use it are deleted. You can undo this with Ctrl+Z.", { names })
                      : t("Remove {names}?\n\nMasters and instances lose their position on these axes, and intermediate and alternate layers that use them are deleted. You can undo this with Ctrl+Z.", { names })
                  );
                  if (!(await askUser({ title: t("Remove axis"), message, okLabel: t("Remove"), danger: true }))) return;
                }
                if (await apply(() => backend.setAxes(a))) setAxes(null);
              }}>{t("Apply axes")}</button>
            </div>
          )}
        </section>

        <section className="fi-section" data-group="masters" aria-labelledby="fi-masters">
          <div className="fi-head">
            <h2 id="fi-masters" className="k-subtitle">{t("Weights (masters)")}</h2>
            <span className="spacer" />
            <button className="btn btn-secondary btn-sm" onClick={() => setAdding({ name: t("Master {n}", { n: info.masters.length + 1 }), copyFrom: info.defaultMasterId, location: Object.fromEntries(info.axes.map((a) => [a.tag, designBounds(a)[2]])) })}>
              <AddIcon size={14} /> {t("Add master")}
            </button>
            <button className="btn btn-secondary btn-sm" onClick={openForeign}>
              <FolderIcon size={14} /> {t("Add from font…")}
            </button>
          </div>
          <details className="fi-named" open={!!info.namedMetrics?.length}>
            <summary className="k-caption">{t("Named metrics")}</summary>
            {(info.namedMetrics ?? []).map((n, i) => {
              const all = info.namedMetrics ?? [];
              const save = (patch: Partial<NamedMetric> | null) => apply(() => backend.setNamedMetrics(patch ? all.map((x, j) => (j === i ? { ...x, ...patch } : x)) : all.filter((_, j) => j !== i)));
              return (
                <div key={i} className="fi-row">
                  <Field label={t("Metric name")} value={n.name} width={120} mono={false} numeric={false} onCommit={(v) => save({ name: v })} />
                  <ScopeFields filter={n.filter ?? ""} label={n.name} onChange={(filter) => save({ filter })} />
                  {info.masters.map((m) => {
                    const v = n.values[m.id] ?? { position: 0, size: 0 };
                    const set = (patch: Partial<Zone>) => save({ values: { ...n.values, [m.id]: { ...v, ...patch } } });
                    return (
                      <span key={m.id} className="row">
                        <span className="k-caption muted">{m.name}</span>
                        <Field label={t("Position of {name} in {master}", { name: n.name, master: m.name })} value={v.position} width={64} onCommit={(x) => set({ position: num(x) })} />
                        <Field label={t("Overshoot of {name} in {master}", { name: n.name, master: m.name })} value={v.size} width={48} onCommit={(x) => set({ size: num(x) })} />
                      </span>
                    );
                  })}
                  <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: n.name })} onClick={() => save(null)}><CloseIcon size={14} /></button>
                </div>
              );
            })}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setNamedMetrics([...(info.namedMetrics ?? []), {
              name: t("Metric {n}", { n: (info.namedMetrics?.length ?? 0) + 1 }),
              values: Object.fromEntries(info.masters.map((m) => [m.id, { position: m.metrics.xHeight, size: 0 }])),
            }]))}><AddIcon size={14} /> {t("Add metric")}</button>
          </details>
          {info.masters.length > 1 && (
            <label className="check-row">
              <input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} />
              <span className="k-body">{t("A metric typed here changes every master")}</span>
            </label>
          )}
          {info.masters.map((m, at) => (
            <div key={m.id} className="fi-master"
              onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-kernest-master")) e.preventDefault(); }}
              onDrop={(e) => { const id = e.dataTransfer.getData("application/x-kernest-master"); if (id) { e.preventDefault(); apply(() => backend.moveMaster(id, at)); } }}>
              <div className="fi-row">
                {info.masters.length > 1 && (
                  <button type="button" className="icon-btn" draggable aria-label={t("Move {name}", { name: m.name })} title={t("Drag to reorder the masters; arrow keys work too")}
                    onDragStart={(e) => e.dataTransfer.setData("application/x-kernest-master", m.id)}
                    onKeyDown={(e) => { const to = e.key === "ArrowUp" ? at - 1 : e.key === "ArrowDown" ? at + 1 : -1; if (to >= 0 && to < info.masters.length) { e.preventDefault(); apply(() => backend.moveMaster(m.id, to)); } }}>⠿</button>
                )}
                <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                  <Field label={t("Master name")} value={m.name} width={160} mono={false} numeric={false} onCommit={(v) => updateMaster(m, { name: v })} />
                </label>
                <label className="info-field" title={t("A glyph drawn as this master's icon in the master switcher")}><span className="k-caption muted">{t("Icon glyph")}</span>
                  <Field label={t("Icon glyph of {name}", { name: m.name })} value={m.iconGlyph ?? ""} width={80} mono={false} numeric={false} onCommit={(v) => apply(() => backend.setMasterIcon(m.id, v.trim() || null))} />
                </label>
                {locFields(m.location, (loc) => updateMaster(m, { location: loc }), `${m.name}`)}
                <span className="info-sep" />
                {(["ascender", "capHeight", "xHeight", "descender", "italicAngle"] as const).map((k) => (
                  <label key={k} className="info-field">
                    <span className="k-caption muted">{t({ ascender: "Ascender", capHeight: "Cap height", xHeight: "x-height", descender: "Descender", italicAngle: "Italic angle" }[k])}</span>
                    <Field label={`${m.name} ${k}`} value={m.metrics[k]} width={64} onCommit={(v) => (together ? apply(() => backend.setMetricEverywhere(k, num(v))) : updateMaster(m, { metrics: { ...m.metrics, [k]: num(v) } }))} />
                  </label>
                ))}
                <span className="spacer" />
                {m.id === info.defaultMasterId && <span className="pill pill-group" title={t("At the default location of every axis")}>{t("Default")}</span>}
                <button className="icon-btn" aria-label={t("Remove {name}", { name: m.name })} title={info.masters.length === 1 ? t("A font needs at least one master") : t("Remove master")} disabled={info.masters.length === 1}
                  onClick={async () => { if (await askUser({ title: t("Remove master"), message: t("Remove the master “{name}” and its outlines and kerning? You can undo this.", { name: m.name }), okLabel: t("Remove"), danger: true })) apply(() => backend.removeMaster(m.id)); }}>
                  <CloseIcon size={14} />
                </button>
              </div>
              <div className="fi-master-cols">
                <div>
                  <HeightsDrawing metrics={m.metrics} zones={m.alignmentZones} />
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("Alignment zones")}</h3>
                  <p className="k-caption muted">{t("Zones keep edges like the baseline and x-height on one pixel row at small sizes. A positive size marks a top edge, a negative size a bottom edge.")}</p>
                  <div className="fi-hint-rows">
                    {m.alignmentZones.map((z, i) => (
                      <div key={i} className="fi-hint-row">
                        <label className="info-field"><span className="k-caption muted">{t("Position")}</span>
                          <Field label={t("Zone position")} value={z.position} onCommit={(v) => apply(() => backend.setAlignmentZones(m.id, m.alignmentZones.map((x, j) => (j === i ? { ...x, position: num(v) } : x))))} />
                        </label>
                        <label className="info-field"><span className="k-caption muted">{t("Size")}</span>
                          <Field label={t("Zone size")} value={z.size} onCommit={(v) => apply(() => backend.setAlignmentZones(m.id, m.alignmentZones.map((x, j) => (j === i ? { ...x, size: num(v) } : x))))} />
                        </label>
                        <button className="icon-btn" aria-label={t("Remove zone")} title={t("Remove zone")}
                          onClick={() => apply(() => backend.setAlignmentZones(m.id, m.alignmentZones.filter((_, j) => j !== i)))}><CloseIcon size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setAlignmentZones(m.id, [...m.alignmentZones, { position: 0, size: 10 }]))}>
                    <AddIcon size={14} /> {t("Add zone")}
                  </button>
                </div>
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("Stems")}</h3>
                  <p className="k-caption muted">{t("Stems are the common stroke widths. PostScript exports use them for hints; TrueType uses the first horizontal stem as its guide width.")}</p>
                  <div className="fi-hint-rows">
                    {m.stems.map((s, i) => (
                      <div key={i} className="fi-hint-row">
                        <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                          <Field label={t("Stem name")} value={s.name} width={120} mono={false} numeric={false} onCommit={(v) => apply(() => backend.setStems(m.id, m.stems.map((x, j) => (j === i ? { ...x, name: v } : x))))} />
                        </label>
                        <label className="info-field"><span className="k-caption muted">{t("Direction")}</span>
                          <select className="select" value={s.horizontal ? "h" : "v"} aria-label={t("Stem direction")}
                            onChange={(e) => apply(() => backend.setStems(m.id, m.stems.map((x, j) => (j === i ? { ...x, horizontal: e.target.value === "h" } : x))))}>
                            <option value="h">{t("Horizontal")}</option>
                            <option value="v">{t("Vertical")}</option>
                          </select>
                        </label>
                        <label className="info-field"><span className="k-caption muted">{t("Width")}</span>
                          <Field label={t("Stem width")} value={s.value} onCommit={(v) => apply(() => backend.setStems(m.id, m.stems.map((x, j) => (j === i ? { ...x, value: num(v) } : x))))} />
                          <ScopeFields filter={info.stemFilters?.[s.name] ?? ""} label={s.name} onChange={(filter) => apply(() => backend.setStemFilter(s.name, filter))} />
                        </label>
                        <button className="icon-btn" aria-label={t("Remove stem")} title={t("Remove stem")}
                          onClick={() => apply(() => backend.setStems(m.id, m.stems.filter((_, j) => j !== i)))}><CloseIcon size={14} /></button>
                      </div>
                    ))}
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setStems(m.id, [...m.stems, { name: t("Stem {n}", { n: m.stems.length + 1 }), horizontal: true, value: 80 }]))}>
                    <AddIcon size={14} /> {t("Add stem")}
                  </button>
                </div>
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("TrueType zones")}</h3>
                  <p className="k-caption muted">{t("Zones for manual TrueType hints (TTFZones). Without them, the alignment zones above are used.")}</p>
                  <TtZoneEditor masterId={m.id} zones={m.ttZones} extras={m.id === info.deltaMasterId} masters={info.masters} apply={apply} />
                </div>
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("TrueType stems")}</h3>
                  <p className="k-caption muted">{t("Stems for manual TrueType hints (TTFStems). Without them, the stems above are used.")}</p>
                  <TtStemEditor masterId={m.id} stems={m.ttStems} extras={m.id === info.deltaMasterId} masters={info.masters} apply={apply} />
                </div>
                </div>
                <div>
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("Line spacing")}</h3>
                  <p className="k-caption muted">{t("How far apart lines of text sit, and where the underline goes. Leave a field empty and it's worked out from the ascender and descender on export.")}</p>
                  <div className="fi-hint-rows fi-spacing-rows">
                    {LINE_SPACING.map(({ key, label }) => (
                      <label key={key} className="info-field"><span className="k-caption muted">{t(label)}</span>
                        <Field label={`${m.name} ${t(label)}`} value={m.vertical?.[key] ?? ""} placeholder={t("auto")}
                          onCommit={(v) => apply(() => backend.setVerticalMetrics(m.id, { ...(m.vertical ?? {}), [key]: v.trim() === "" ? null : num(v) }))} />
                      </label>
                    ))}
                  </div>
                  <label className="check-row">
                    <input type="checkbox" checked={info.useTypoMetrics} onChange={(e) => apply(() => backend.setUseTypoMetrics(e.target.checked))} />
                    <span className="k-body">{t("Use Typo Metrics")}</span>
                    <span className="k-caption muted">{t("whole font: apps space lines by the typo values")}</span>
                  </label>
                </div>
                <div className="fi-hint-editor">
                  <h3 className="k-body-strong">{t("Parameters for this master")}</h3>
                  <p className="k-caption muted">{t("Parameters for this master only. Its OS/2 values win over the font's; instances between masters get the numbers interpolated.")}</p>
                  {(m.customParameters ?? []).length > 0 && (
                    <ParamsTable params={m.customParameters ?? []} onSave={(list) => apply(() => backend.setMasterCustomParameters(m.id, list))} />
                  )}
                  <div className="fi-row">
                    <AddOs2Param onAdd={(p) => apply(() => backend.setMasterCustomParameters(m.id, [...(m.customParameters ?? []), p]))} />
                    <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setMasterCustomParameters(m.id, [...(m.customParameters ?? []), { name: t("New parameter"), value: "1" }]))}>
                      <AddIcon size={14} /> {t("Add parameter")}
                    </button>
                  </div>
                </div>
                </div>
              </div>
            </div>
          ))}
          <div className="fi-head fi-subhead">
            <h3 className="k-label">{t("Number values")}</h3>
            <span className="k-caption muted">{t("Numbers for feature code: write $name or ${name*2}. Static fonts get each master's value (interpolated for instances); variable fonts get a value that varies.")}</span>
            <span className="spacer" />
            <button className="btn btn-secondary btn-sm"
              onClick={() => {
                let n = 1;
                while (info.numbers[`number${n}`]) n++;
                apply(() => backend.setNumbers({ ...info.numbers, [`number${n}`]: Object.fromEntries(info.masters.map((m) => [m.id, 0])) }));
              }}>
              <AddIcon size={14} /> {t("Add number")}
            </button>
          </div>
          {Object.keys(info.numbers).length > 0 && (
            <div className="fi-numbers" role="table" aria-label={t("Number values")}>
              <div className="fi-numbers-row fi-params-head" role="row" style={{ gridTemplateColumns: `160px repeat(${info.masters.length}, 90px) 32px` }}>
                <span className="k-caption muted" role="columnheader">{t("Name")}</span>
                {info.masters.map((m) => <span key={m.id} className="k-caption muted" role="columnheader">{m.name}</span>)}
                <span />
              </div>
              {Object.entries(info.numbers).map(([name, values]) => {
                const rename = (to: string) => {
                  if (to === name) return;
                  const next: Record<string, Record<string, number>> = {};
                  for (const [k, v] of Object.entries(info.numbers)) next[k === name ? to : k] = v;
                  apply(() => backend.setNumbers(next));
                };
                return (
                  <div key={name} className="fi-numbers-row" role="row" style={{ gridTemplateColumns: `160px repeat(${info.masters.length}, 90px) 32px` }}>
                    <Field label={t("Number name")} value={name} width={150} mono numeric={false} onCommit={rename} />
                    {info.masters.map((m) => (
                      <Field key={m.id} label={t("{name} in {master}", { name, master: m.name })} value={values[m.id] ?? 0} width={80}
                        onCommit={(v) => apply(() => backend.setNumbers({ ...info.numbers, [name]: { ...values, [m.id]: Number(v) } }))} />
                    ))}
                    <button className="icon-btn" aria-label={t("Remove {name}", { name })} title={t("Remove number")}
                      onClick={() => { const next = { ...info.numbers }; delete next[name]; apply(() => backend.setNumbers(next)); }}><CloseIcon size={14} /></button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="fi-head fi-subhead">
            <h3 className="k-label">{t("Virtual masters")}</h3>
            <span className="k-caption muted">{t("A location only glyphs with intermediate layers there use, such as a Crossbar axis that changes A, E, F and H. Other glyphs stay as they are.")}</span>
            <span className="spacer" />
            <button className="btn btn-secondary btn-sm" disabled={info.axes.length === 0}
              onClick={() => apply(() => backend.setVirtualMasters([...info.virtualMasters, { name: t("Virtual master {n}", { n: info.virtualMasters.length + 1 }), location: Object.fromEntries(info.axes.map((a) => [a.tag, designBounds(a)[1]])) }]))}>
              <AddIcon size={14} /> {t("Add virtual master")}
            </button>
          </div>
          {info.virtualMasters.map((vm: VirtualMaster, i: number) => {
            const put = (p: Partial<VirtualMaster>) => apply(() => backend.setVirtualMasters(info.virtualMasters.map((x, j) => (j === i ? { ...x, ...p } : x))));
            return (
              <div key={i} className="fi-row fi-master fi-virtual">
                <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                  <Field label={t("Virtual master name")} value={vm.name} width={160} mono={false} numeric={false} onCommit={(v) => put({ name: v })} />
                </label>
                {locFields(vm.location, (loc) => put({ location: loc }), vm.name)}
                <span className="spacer" />
                <button className="icon-btn" aria-label={t("Remove {name}", { name: vm.name })} title={t("Remove virtual master")}
                  onClick={() => apply(() => backend.setVirtualMasters(info.virtualMasters.filter((_, j) => j !== i)))}><CloseIcon size={14} /></button>
              </div>
            );
          })}
          {adding && (
            <div className="fi-master fi-adding">
              <div className="fi-row">
                <label className="info-field"><span className="k-caption muted">{t("New master name")}</span>
                  <input className="metric-input text-field" style={{ width: 160 }} value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
                </label>
                <label className="info-field"><span className="k-caption muted">{t("Copy outlines from")}</span>
                  <select className="select" value={adding.copyFrom} onChange={(e) => setAdding({ ...adding, copyFrom: e.target.value })}>
                    {info.masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    <option value="">{t("Nothing (empty master)")}</option>
                  </select>
                </label>
                {locFields(adding.location, (loc) => setAdding({ ...adding, location: loc }), t("New master"))}
                <span className="spacer" />
                <button className="btn btn-secondary btn-sm" onClick={() => setAdding(null)}>{t("Cancel")}</button>
                <button className="btn btn-primary btn-sm" onClick={async () => { if (await apply(() => backend.addMaster(adding.copyFrom, adding.name, adding.location))) setAdding(null); }}>{t("Add")}</button>
              </div>
              {info.axes.length === 0 && <p className="k-caption muted">{t("Tip: add an axis first so masters can sit at different locations.")}</p>}
            </div>
          )}
        </section>

        <section className="fi-section" data-group="exports" aria-labelledby="fi-instances">
          <div className="fi-head">
            <h2 id="fi-instances" className="k-subtitle">{t("Styles (instances)")}</h2>
            <span className="spacer" />
            <button className="btn btn-secondary btn-sm" disabled={curInst().length === 0}
              title={t("Interpolate one master per instance and open them as a new unsaved font.")}
              onClick={onGenerateInstances}>
              {t("Generate as New Font")}
            </button>
            <button className="btn btn-secondary btn-sm" disabled={info.axes.length === 0} title={info.axes.length === 0 ? t("Add an axis first") : undefined}
              onClick={() => { setPicked(instDraft.length); setInstances([...instDraft, { name: t("Instance {n}", { n: instDraft.length + 1 }), location: Object.fromEntries(info.axes.map((a) => [a.tag, designBounds(a)[1]])), export: true }]); }}>
              <AddIcon size={14} /> {t("Add instance")}
            </button>
            <button className="btn btn-secondary btn-sm" disabled={info.axes.length === 0} title={info.axes.length === 0 ? t("Add an axis first") : t("One instance at each master that doesn't have one yet")}
              onClick={() => {
                const at = (loc: Location) => info.axes.map((a) => loc[a.tag]).join(" ");
                const taken = new Set(instDraft.map((i) => at(i.location)));
                const added = info.masters.filter((m) => !taken.has(at(m.location))).map((m) => ({ name: m.name, location: { ...m.location }, export: true }));
                if (!added.length) return;
                setPicked(instDraft.length);
                setInstances([...instDraft, ...added]);
              }}>
              {t("Add for each master")}
            </button>
          </div>
          {instDraft.length > 0 && (
            <ul className="fi-style-list" aria-label={t("Styles (instances)")}>
              {instDraft.map((it, i) => (
                <li key={i}>
                  <button type="button" draggable className={`list-item${i === Math.min(picked, instDraft.length - 1) ? " is-selected" : ""}`} aria-pressed={i === Math.min(picked, instDraft.length - 1)} onClick={() => setPicked(i)}
                    onDragStart={(e) => { draggedInstance.current = i; e.dataTransfer.setData("text/plain", String(i)); }}
                    onDragOver={(e) => { if (draggedInstance.current !== null) e.preventDefault(); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = draggedInstance.current;
                      draggedInstance.current = null;
                      if (from === null || from === i) return;
                      const next = [...curInst()];
                      const [moved] = next.splice(from, 1);
                      next.splice(i, 0, moved);
                      setPicked(i);
                      setInstances(next);
                    }}>
                    <span>{it.name}</span>
                    <span className="list-meta">{Object.values(it.location).map((v) => Math.round(v)).join(" · ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {instDraft.length > 1 && (
            <div className="fi-row">
              {([[-1, t("Move up")], [1, t("Move down")]] as const).map(([step, label]) => {
                const i = Math.min(picked, instDraft.length - 1);
                return (
                  <button key={step} type="button" className="btn btn-secondary btn-sm" disabled={i + step < 0 || i + step >= instDraft.length}
                    onClick={() => { const next = [...curInst()]; [next[i], next[i + step]] = [next[i + step], next[i]]; setPicked(i + step); setInstances(next); }}>{label}</button>
                );
              })}
            </div>
          )}
          {instDraft.length > 0 && (
            <div className="fi-row">
              <button type="button" className="btn btn-secondary btn-sm" disabled={info.axes.length === 0}
                title={t("Adds a master here, with the outlines the font interpolates at this instance")}
                onClick={async () => {
                  const it = instDraft[Math.min(picked, instDraft.length - 1)];
                  await apply(() => backend.addMasterAtInstance(it.name, it.location));
                }}>{t("Instance as master")}</button>
            </div>
          )}
          {instDraft.length === 0 ? (
            <p className="k-caption muted">{t("No instances. Instances are the named styles (e.g. SemiBold) that get exported.")}</p>
          ) : instDraft.map((it, i) => {
            if (i !== Math.min(picked, instDraft.length - 1)) return null;
            const patch = (p: Partial<Instance>) => setInstances(curInst().map((x, j) => (j === i ? { ...x, ...p } : x)));
            const link = it.styleLink;
            const kind = link ? (link.bold && link.italic ? "boldItalic" : link.bold ? "bold" : "italic") : "";
            const setKind = (k: string) => patch({
              styleLink: k === "" ? undefined : { bold: k === "bold" || k === "boldItalic", italic: k === "italic" || k === "boldItalic", base: link?.base ?? "" },
            });
            return (
            <div key={i} className="fi-row fi-instance">
              <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                <Field label={t("Instance name")} value={it.name} width={160} mono={false} numeric={false} onCommit={(v) => patch({ name: v })} />
              </label>
              <label className="info-field" title={t("Export this instance as part of another family, such as Lexend Deca. Empty uses the font's family name.")}><span className="k-caption muted">{t("Family name")}</span>
                <Field label={t("Instance family name")} value={it.familyName ?? ""} width={160} mono={false} numeric={false} placeholder={info.familyName} onCommit={(v) => {
                  const f = v.trim();
                  if ([...f].length > 63) { onError(t("Family name \"{name}\" is too long; use at most 63 characters.", { name: f })); return false; }
                  patch({ familyName: f === "" ? undefined : f });
                }} />
              </label>
              {hasLabels(axesDraft) && (
                <span className="k-caption muted axis-user" title={t("The style name apps show for this instance, from the axis value names.")}>
                  {t("STAT name: {name}", { name: statStyleName(axesDraft, it, instDraft) })}
                </span>
              )}
              {hasLabels(axesDraft) && (
                <fieldset className="fi-elidable" title={t("Marks the axis value name at this instance's location as one apps may leave out, like Regular on the weight axis (Elidable STAT Axis Value Name).")}>
                  <legend className="k-caption muted">{t("Elidable")}</legend>
                  {axesDraft.filter((a) => (a.labels?.length ?? 0) > 0).map((a) => {
                    const on = (it.names?.elidableStatAxes ?? []).includes(a.tag);
                    return (
                      <label key={a.tag} className="check-row">
                        <input type="checkbox" checked={on} aria-label={t("Elidable {axis} name for {name}", { axis: a.name, name: it.name })} onChange={(e) => {
                          const rest = (it.names?.elidableStatAxes ?? []).filter((x) => x !== a.tag);
                          const list = e.target.checked ? [...rest, a.tag] : rest;
                          patch({ names: { ...it.names, elidableStatAxes: list.length ? list : undefined } });
                        }} />
                        <span className="k-caption">{a.name}</span>
                      </label>
                    );
                  })}
                </fieldset>
              )}
              {hasLabels(axesDraft) && (
                <label className="info-field" title={t("For an instance that differs from the origin on one axis only: its style name becomes the STAT entry of that axis (Style Name as STAT entry).")}>
                  <span className="k-caption muted">{t("Style name as STAT entry")}</span>
                  <select className="select" aria-label={t("Style name as STAT entry for {name}", { name: it.name })} value={it.names?.styleNameStatAxis ?? ""}
                    onChange={(e) => patch({ names: { ...it.names, styleNameStatAxis: e.target.value || undefined } })}>
                    <option value="">{t("None")}</option>
                    {axesDraft.map((a) => <option key={a.tag} value={a.tag}>{a.name}</option>)}
                  </select>
                </label>
              )}
              {locFields(it.location, (loc) => patch({ location: loc }), it.name)}
              {info.masters.length > 1 && info.axes.some((a) => {
                const at = (l: Location) => l[a.tag] ?? designBounds(a)[1];
                const span = info.masters.map((m) => at(m.location));
                return at(it.location) < Math.min(...span) || at(it.location) > Math.max(...span);
              }) && (
                <span className="k-caption muted fi-instance-note">{t("Outside the masters: extrapolated, and only in static fonts.")}</span>
              )}
              <label className="info-field" title={t("OS/2 weight class, 100 (Thin) to 900 (Black). Empty picks it from the weight axis.")}><span className="k-caption muted">{t("Weight class")}</span>
                <Field label={t("Weight class")} value={it.weightClass ?? ""} width={88} placeholder={t("Automatic")} onCommit={(v) => {
                  if (v.trim() === "") return patch({ weightClass: undefined });
                  const n = num(v);
                  if (!Number.isInteger(n) || n < 1 || n > 1000) { onError(t("Weight class must be a whole number from 1 to 1000.")); return false; }
                  patch({ weightClass: n });
                }} />
              </label>
              <label className="info-field" title={t("OS/2 width class, 1 (ultra-condensed) to 9 (ultra-expanded). Empty picks it from the width axis.")}><span className="k-caption muted">{t("Width class")}</span>
                <Field label={t("Width class")} value={it.widthClass ?? ""} width={88} placeholder={t("Automatic")} onCommit={(v) => {
                  if (v.trim() === "") return patch({ widthClass: undefined });
                  const n = num(v);
                  if (!Number.isInteger(n) || n < 1 || n > 9) { onError(t("Width class must be a whole number from 1 to 9.")); return false; }
                  patch({ widthClass: n });
                }} />
              </label>
              <label className="info-field" title={t("Links this instance as the bold or italic of another, so apps group them into one family.")}><span className="k-caption muted">{t("Style link")}</span>
                <select className="select" value={kind} aria-label={t("Style link")} onChange={(e) => setKind(e.target.value)}>
                  <option value="">{t("None")}</option>
                  <option value="bold">{t("Bold")}</option>
                  <option value="italic">{t("Italic")}</option>
                  <option value="boldItalic">{t("Bold Italic")}</option>
                </select>
              </label>
              {kind !== "" && (
                <label className="info-field"><span className="k-caption muted">{t("Style of")}</span>
                  <select className="select" value={link?.base ?? ""} aria-label={t("Style of")} onChange={(e) => patch({ styleLink: { bold: link?.bold ?? false, italic: link?.italic ?? false, base: e.target.value } })}>
                    <option value="">{t("This family")}</option>
                    {instDraft.filter((_, j) => j !== i).map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
                  </select>
                </label>
              )}
              <label className="check-row fi-export" title={t("Export this instance as a static font")}>
                <input type="checkbox" checked={it.export !== false} aria-label={t("Export {name}", { name: it.name })}
                  onChange={(e) => patch({ export: e.target.checked })} />
                <span className="k-caption">{t("Export")}</span>
              </label>
              <label className="check-row fi-export" title={t("Autohint this instance's TrueType fonts when the export turns hinting on (Autohint). Off exports it unhinted.")}>
                <input type="checkbox" checked={it.autohint !== false} aria-label={t("Autohint {name}", { name: it.name })}
                  onChange={(e) => patch({ autohint: e.target.checked ? undefined : false })} />
                <span className="k-caption">{t("Autohint")}</span>
              </label>
              <span className="spacer" />
              <SwapFields rename={it.renameGlyphs} remove={it.removeGlyphs} onChange={(renameGlyphs, removeGlyphs) => patch({ renameGlyphs, removeGlyphs })} />
              <button className="icon-btn" aria-label={t("Remove {name}", { name: it.name })} title={t("Remove instance")} onClick={() => setInstances(curInst().filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
              <NamingFields names={it.names} instance={it.name} onChange={(names) => patch({ names })} />
              <GlyphProcessingFields value={it} rename={it.renameGlyphs} remove={it.removeGlyphs} owner={it.name} variable={false} onChange={(p) => patch(p)} />
              <FeatureCodeFields params={it.featureParameters} owner={it.name} onChange={(featureParameters) => patch({ featureParameters })} />
              <InstanceParamsFields params={it.customParameters} onChange={(list) => patch({ customParameters: list.length ? list : undefined })} />
            </div>
            );
          })}
          {instances && (
            <div className="fi-actions">
              <span className="spacer" />
              <button className="btn btn-secondary btn-sm" onClick={() => setInstances(null)}>{t("Discard")}</button>
              <button className="btn btn-primary btn-sm" onClick={async () => { const list = drafts.current.instances; if (list && await apply(() => backend.setInstances(list))) setInstances(null); }}>{t("Apply instances")}</button>
            </div>
          )}
        </section>

        <section className="fi-section" data-group="exports" aria-labelledby="fi-variable">
          <div className="fi-head">
            <h2 id="fi-variable" className="k-subtitle">{t("Variable fonts")}</h2>
            <span className="spacer" />
            <button className="btn btn-secondary btn-sm" disabled={info.axes.length === 0} title={info.axes.length === 0 ? t("Add an axis first") : undefined}
              onClick={() => { const n = curVf().length + 1; setVariableFonts([...curVf(), { name: t("Variable font {n}", { n }), fileName: `${info.familyName.replace(/\s+/g, "")}-${n}`, axes: [], glyphs: [] }]); }}>
              <AddIcon size={14} /> {t("Add variable font")}
            </button>
          </div>
          <p className="k-caption muted">{t("Extra variable fonts built from this family. Each keeps a range of the axes and a set of glyphs; export writes one file per entry.")}</p>
          {vfDraft.length === 0 ? (
            <p className="k-caption muted">{t("No extra variable fonts. Export builds one variable font covering every axis.")}</p>
          ) : vfDraft.map((vf, i) => {
            const patch = (p: Partial<VariableFontSetting>) => setVariableFonts(curVf().map((x, j) => (j === i ? { ...x, ...p } : x)));
            const setRange = (tag: string, field: "min" | "max", v: string) => {
              const val = v.trim() === "" ? null : num(v);
              const axes = [...(vf.axes ?? [])];
              const idx = axes.findIndex((s) => s.tag === tag);
              const next = { ...(idx >= 0 ? axes[idx] : { tag, min: null, max: null }), [field]: val };
              if (next.min == null && next.max == null) { if (idx >= 0) axes.splice(idx, 1); }
              else if (idx >= 0) axes[idx] = next; else axes.push(next);
              patch({ axes });
            };
            return (
            <div key={i} className="fi-vf">
              <div className="fi-row">
                <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
                  <Field label={t("Variable font name")} value={vf.name} width={160} mono={false} numeric={false} onCommit={(v) => patch({ name: v })} />
                </label>
                <label className="info-field" title={t("The file name without extension, e.g. MyFont-Light.")}><span className="k-caption muted">{t("File name")}</span>
                  <Field label={t("File name")} value={vf.fileName} width={200} mono={false} numeric={false} onCommit={(v) => patch({ fileName: v })} />
                </label>
                <label className="info-field" title={t("A family name of its own for this variable font, so it can be installed next to the static fonts. Empty uses the font's family name.")}><span className="k-caption muted">{t("Family name")}</span>
                  <Field label={t("Variable font family name")} value={vf.familyName ?? ""} width={180} mono={false} numeric={false} placeholder={info.familyName} onCommit={(v) => {
                    const f = v.trim();
                    if ([...f].length > 63) { onError(t("Family name \"{name}\" is too long; use at most 63 characters.", { name: f })); return false; }
                    patch({ familyName: f === "" || f === info.familyName ? undefined : f });
                  }} />
                </label>
                <NameRecordsField records={vf.nameRecords} label={t("Name table entries for {name}", { name: vf.name })} onChange={(nameRecords) => patch({ nameRecords: nameRecords.length ? nameRecords : undefined })} />
                {info.masters.length > 1 && (
                  <label className="info-field" title={t("The master this variable font uses as its default (Variable Font Origin). Apps show the default when no axis is set.")}><span className="k-caption muted">{t("Origin")}</span>
                    <select className="select" value={vf.origin ?? ""} aria-label={t("Origin of {name}", { name: vf.name })} onChange={(e) => patch({ origin: e.target.value === "" ? undefined : e.target.value })}>
                      <option value="">{t("Default master")}</option>
                      {info.masters.map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="check-row fi-export" title={t("Write a STAT table with the axis value names (Export STAT Table). Turn it off to leave the table out.")}>
                  <input type="checkbox" checked={vf.exportStat !== false} aria-label={t("Export STAT table for {name}", { name: vf.name })}
                    onChange={(e) => patch({ exportStat: e.target.checked ? undefined : false })} />
                  <span className="k-caption">{t("STAT table")}</span>
                </label>
                <span className="spacer" />
                <button className="icon-btn" aria-label={t("Remove {name}", { name: vf.name })} title={t("Remove variable font")} onClick={() => setVariableFonts(curVf().filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
              </div>
              <div className="fi-row">
                {info.axes.map((a) => {
                  const sub = (vf.axes ?? []).find((s) => s.tag === a.tag);
                  const own = vf.axisMappings?.[a.tag];
                  // With its own mapping, this variable font's ranges are in its own user values.
                  const [low, , high] = designBounds(a);
                  const bound = (design: number, fallback: number) => (own ? fmtCoord(designToUser({ ...a, map: own }, design)) : String(fallback));
                  const setMapping = (v: string) => {
                    const parts = v.split(",").map((s) => s.trim()).filter(Boolean);
                    const points = parts.map((s) => s.split("=").map((n) => (n.trim() === "" ? NaN : Number(n))) as [number, number]);
                    if (points.some((p) => p.length !== 2 || !p.every(Number.isFinite))) {
                      onError(t("Write the mapping as user=design pairs, such as 300=40, 700=120."));
                      return false;
                    }
                    const rest = { ...vf.axisMappings };
                    if (points.length) rest[a.tag] = points.sort((p, q) => p[0] - q[0]);
                    else delete rest[a.tag];
                    patch({ axisMappings: Object.keys(rest).length ? rest : undefined });
                  };
                  return (
                    <div key={a.tag} className="info-field fi-vf-axis">
                      <span className="k-caption muted">{a.name} ({a.tag})</span>
                      <span className="fi-vf-range">
                        <Field label={t("{name} minimum", { name: a.name })} value={sub?.min ?? ""} width={72} placeholder={bound(low, a.min)} onCommit={(v) => setRange(a.tag, "min", v)} />
                        <span className="k-caption muted">–</span>
                        <Field label={t("{name} maximum", { name: a.name })} value={sub?.max ?? ""} width={72} placeholder={bound(high, a.max)} onCommit={(v) => setRange(a.tag, "max", v)} />
                      </span>
                      <span title={t("This variable font's own user=design mapping for the axis (Axis Mappings). Empty uses the font's.")}>
                        <Field label={t("{name} mapping of {font}", { name: a.name, font: vf.name })} value={(own ?? []).map(([u, d]) => `${u}=${d}`).join(", ")} width={168} numeric={false}
                          placeholder={(a.map ?? []).map(([u, d]) => `${u}=${d}`).join(", ") || `${fmtCoord(low)}=${fmtCoord(low)}, ${fmtCoord(high)}=${fmtCoord(high)}`} onCommit={setMapping} />
                      </span>
                    </div>
                  );
                })}
                <label className="info-field"><span className="k-caption muted">{t("Glyphs")}</span>
                  <Field label={t("Glyphs")} value={(vf.glyphs ?? []).join(", ")} width={240} mono={false} numeric={false}
                    onCommit={(v) => patch({ glyphs: v.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean) })} />
                </label>
                <span className="k-caption muted fi-vf-glyphs-hint">{t("Empty keeps every glyph. * and ? work as wildcards.")}</span>
                <SwapFields rename={vf.renameGlyphs} remove={vf.removeGlyphs} onChange={(renameGlyphs, removeGlyphs) => patch({ renameGlyphs, removeGlyphs })} />
              </div>
              <GlyphProcessingFields value={vf} rename={vf.renameGlyphs} remove={vf.removeGlyphs} owner={vf.name} variable={true} onChange={(p) => patch(p)} />
              <FeatureCodeFields params={vf.featureParameters} owner={vf.name} onChange={(featureParameters) => patch({ featureParameters })} />
              {info.masters.length > 1 && (
                <fieldset className="fi-row fi-vf-masters" title={t("Masters left out of this variable font. Its axes shrink to the masters that remain.")}>
                  <legend className="k-caption muted">{t("Disable masters")}</legend>
                  {info.masters.map((m) => {
                    const off = (vf.disabledMasters ?? []).includes(m.name);
                    return (
                      <label key={m.id} className="check-row">
                        <input type="checkbox" checked={off} aria-label={t("Leave out {name}", { name: m.name })} onChange={(e) => {
                          const rest = (vf.disabledMasters ?? []).filter((n) => n !== m.name);
                          patch({ disabledMasters: e.target.checked ? [...rest, m.name] : rest });
                        }} />
                        {m.name}
                      </label>
                    );
                  })}
                </fieldset>
              )}
            </div>
            );
          })}
          {variableFonts && (
            <div className="fi-actions">
              <span className="spacer" />
              <button className="btn btn-secondary btn-sm" onClick={() => setVariableFonts(null)}>{t("Discard")}</button>
              <button className="btn btn-primary btn-sm" onClick={async () => { const list = drafts.current.variableFonts; if (list && await apply(() => backend.setVariableFonts(list))) setVariableFonts(null); }}>{t("Apply variable fonts")}</button>
            </div>
          )}
        </section>

        <div className="fi-group-wrap" data-group="features"><FeaturesSection version={version} onChanged={onChanged} onError={onError} /></div>

        <section className="fi-section" data-group="other" aria-labelledby="fi-order">
          <div className="fi-head">
            <h2 id="fi-order" className="k-subtitle">{t("Glyph order")}</h2>
            <span className="k-caption muted">{t("The order glyphs export in. One name per line; .notdef is always first.")}</span>
          </div>
          <textarea
            className="notes-area glyph-order-area"
            aria-label={t("Glyph order")}
            spellCheck={false}
            value={orderText ?? info.glyphOrder.join("\n")}
            onChange={(e) => setOrderText(e.target.value)}
          />
          {orderText !== null && (
            <div className="fi-actions">
              <span className="k-caption muted">{t("Every glyph must appear once. The order is saved with the font and used on export.")}</span>
              <span className="spacer" />
              <button className="btn btn-secondary btn-sm" onClick={() => setOrderText(null)}>{t("Discard")}</button>
              <button className="btn btn-primary btn-sm" onClick={async () => {
                const names = orderText.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);
                if (await apply(() => backend.setGlyphOrder(names))) setOrderText(null);
              }}>{t("Apply order")}</button>
            </div>
          )}
        </section>

        <section className="fi-section" data-group="notes" aria-labelledby="fi-notes">
          <div className="fi-head">
            <h2 id="fi-notes" className="k-subtitle">{t("Notes")}</h2>
            <span className="k-caption muted">{t("Saved with the font, never exported. Markdown: # headings, **bold**, _italic_, - lists, [links](https://…).")}</span>
            <span className="spacer" />
            <div className="segmented" role="group" aria-label={t("Notes view")}>
              <button type="button" className={`segment${!notesPreview ? " is-selected" : ""}`} aria-pressed={!notesPreview} onClick={() => setNotesPreview(false)}>{t("Edit")}</button>
              <button type="button" className={`segment${notesPreview ? " is-selected" : ""}`} aria-pressed={notesPreview} onClick={() => setNotesPreview(true)}>{t("Preview")}</button>
            </div>
          </div>
          {notesPreview ? (info.notes.trim() ? <NotesPreview text={info.notes} /> : <p className="k-caption muted">{t("No notes yet.")}</p>) : <textarea
            className="notes-area"
            aria-label={t("Notes")}
            defaultValue={info.notes}
            key={info.notes}
            placeholder={t("Notes to yourself about this font.")}
            onBlur={(e) => { const v = e.currentTarget.value; if (v !== info.notes) apply(() => backend.setNotes(v)); }}
            onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.value = info.notes; e.currentTarget.blur(); } }}
          />}
        </section>

        <section className="fi-section" data-group="params" aria-labelledby="fi-params">
          <div className="fi-head">
            <h2 id="fi-params" className="k-subtitle">{t("Custom parameters")}</h2>
            <span className="k-caption muted">{t("Settings from a Glyphs source. They're kept with the font and written back by Save As .glyphs. Kernest applies the OS/2 and post table ones (fsType, panose, unicodeRanges, codePageRanges, isFixedPitch, strikeout, subscript and superscript), Export sbix Table, SBIX to SVG, Color Layers to SVG, Export COLR Table, Color Palette for CPAL and Color Palette for SVG when it exports; it keeps the others without using them. Masters can have their own under Masters › Parameters.")}</span>
            <span className="spacer" />
            <AddOs2Param onAdd={(p) => apply(() => backend.setCustomParameters([...info.customParameters, p]))} />
            <select className="metric-input fi-param-add" aria-label={t("Add an export switch")} value=""
              onChange={(e) => {
                const [name, value] = e.target.value.split("|");
                if (name) apply(() => backend.setCustomParameters([...info.customParameters, { name, value }]));
              }}>
              <option value="">{t("Add export switch…")}</option>
              <option value="Export sbix Table|0">{t("Export sbix Table (off: leave sbix out)")}</option>
              <option value="SBIX to SVG|128">{t("SBIX to SVG (pixel size)")}</option>
              <option value="Color Layers to SVG|1">{t("Color Layers to SVG")}</option>
              <option value="Export COLR Table|0">{t("Export COLR Table (off: leave colour out)")}</option>
              <option value="Color Palette for CPAL|1">{t("Color Palette for CPAL (number, from 0)")}</option>
              <option value="Color Palette for SVG|1">{t("Color Palette for SVG (number, from 0)")}</option>
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setCustomParameters([...info.customParameters, { name: t("New parameter"), value: "1" }]))}>
              <AddIcon size={14} /> {t("Add parameter")}
            </button>
          </div>
          {info.customParameters.length === 0 && (
            <p className="k-caption muted">{t("None yet. Add one above, paste copied parameters below, or import a Glyphs file that has them.")}</p>
          )}
          <ParamsTable params={info.customParameters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />
          {(info.os2Warnings ?? []).length > 0 && (
            <ul className="notice notice-warning k-label fi-param-warnings">
              {info.os2Warnings!.map((w) => <li key={w}>{translateMessage(w)}</li>)}
            </ul>
          )}
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-hinting">
          <div className="fi-head">
            <h2 id="fi-hinting" className="k-subtitle">{t("Hinting")}</h2>
            <span className="k-caption muted">{t("TrueType autohinting on export (TTF and WOFF2). Turn it on in the Export dialog.")}</span>
          </div>
          <div className="fi-row">
            {([
              ["rangeMin", "Smallest size (px)", "Hinting starts at this many pixels per em"],
              ["rangeMax", "Largest size (px)", "Above this size the font isn't hinted"],
              ["increaseXHeight", "Increase x-height up to (px)", "Rounds the x-height up at small sizes for legibility; 0 is off"],
            ] as const).map(([key, en, hintEn]) => { const label = t(en), hint = t(hintEn); return (
              <label key={key} className="info-field" title={hint}><span className="k-caption muted">{label}</span>
                <Field label={label} value={info.hinting[key]} onCommit={(v) => {
                  const n = num(v);
                  if (!Number.isInteger(n)) { onError(t("{name}: enter a whole number.", { name: label })); return false; }
                  return apply(() => backend.setHinting({ ...info.hinting, [key]: n }));
                }} />
              </label>
            ); })}
            <label className="check-row" title={t("Hint accented letters and other composites as whole glyphs, not through their components")}>
              <input type="checkbox" checked={info.hinting.hintComposites}
                onChange={(e) => apply(() => backend.setHinting({ ...info.hinting, hintComposites: e.target.checked }))} />
              <span className="k-body">{t("Hint composites as whole glyphs")}</span>
            </label>
          </div>
          {(() => {
            const h = info.hinting;
            const setH = (p: Partial<Hinting>) => apply(() => backend.setHinting({ ...h, ...p }));
            const optNum = (key: "hintingLimit" | "fallbackStemWidth", label: string) => (v: string) => {
              if (v.trim() === "") return setH({ [key]: undefined });
              const n = Number(v);
              if (!Number.isInteger(n) || n < 0 || n > 65535) { onError(t("{name}: enter a whole number.", { name: label })); return false; }
              return setH({ [key]: n });
            };
            const text = (key: "stemWidthMode" | "defaultScript" | "fallbackScript" | "xHeightSnappingExceptions") => (v: string) => setH({ [key]: v.trim() === "" ? undefined : v.trim() });
            const more = [h.hintingLimit, h.fallbackStemWidth, h.stemWidthMode, h.defaultScript, h.fallbackScript, h.xHeightSnappingExceptions].filter((x) => x != null).length
              + [h.windowsCompatibility, h.symbol, h.adjustSubglyphs, h.fallbackScaling, h.ttfaTable, h.noInfo].filter(Boolean).length;
            return (
              <details className="fi-processing fi-autohint-more">
                <summary className="k-caption">{more > 0 ? tn(more, "More autohint options ({n} set)", "More autohint options ({n} set)", { n: more }) : t("More autohint options")}</summary>
                <div className="fi-row">
                  <label className="info-field" title={t("Above this size no hinting instructions run at all (-G). 0 means no limit.")}><span className="k-caption muted">{t("Hinting limit (px)")}</span>
                    <Field label={t("Hinting limit (px)")} value={h.hintingLimit ?? ""} placeholder="200" onCommit={optNum("hintingLimit", t("Hinting limit (px)"))} />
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
                    ["windowsCompatibility", "Windows compatibility", "Adds zones for usWinAscent and usWinDescent so nothing is clipped on Windows (-W)"],
                    ["symbol", "Symbol font", "Hints the font without script rules (-s)"],
                    ["adjustSubglyphs", "Adjust components", "Lets the hinter move the components of composite glyphs (-p)"],
                    ["fallbackScaling", "Fallback scaling", "Scales glyphs of the fallback script instead of hinting them (-S)"],
                    ["ttfaTable", "TTFA table", "Adds a table that records the autohint options used (-t)"],
                    ["noInfo", "No version info", "Leaves the autohinter's details out of the version string (-n)"],
                  ] as const).map(([key, en, hintEn]) => (
                    <label key={key} className="check-row" title={t(hintEn)}>
                      <input type="checkbox" checked={h[key] === true} onChange={(e) => setH({ [key]: e.target.checked || undefined })} />
                      <span className="k-body">{t(en)}</span>
                    </label>
                  ))}
                </div>
              </details>
            );
          })()}
          <h3 className="k-label fi-sub">{t("Tables")}</h3>
          <label className="check-row" title={t("Adds a legacy kern table with the kerning as glyph pairs to static fonts, for apps that don't read GPOS kerning (Export kern Table). Variable fonts never get one.")}>
            <input type="checkbox" checked={info.exportKernTable} onChange={(e) => apply(() => backend.setExportKernTable(e.target.checked))} />
            <span className="k-body">{t("Export kern table")}</span>
            <span className="k-caption muted">{t("for older apps; static fonts only")}</span>
          </label>
          <h3 className="k-label fi-sub">{t("gasp table")}</h3>
          <p className="k-caption muted">{t("How TrueType exports are rendered at each size range (gasp Table). It replaces the autohinter's own table.")}</p>
          <GaspEditor gasp={info.gasp} onApply={(gasp) => apply(() => backend.setGasp(gasp))} />
          <h3 className="k-label fi-sub">{t("PostScript hints")}</h3>
          <div className="fi-row">
            {([
              ["blueScale", "Blue scale", "How strongly overshoots are kept at small sizes; 0.039625 is the usual value"],
              ["blueShift", "Blue shift", "How far an overshoot must reach past a zone to stay visible"],
              ["blueFuzz", "Blue fuzz", "Extra reach around each zone when matching edges"],
            ] as const).map(([key, en, hintEn]) => { const label = t(en), hint = t(hintEn); return (
              <label key={key} className="info-field" title={hint}><span className="k-caption muted">{label}</span>
                <Field label={label} value={info.psHinting[key]} onCommit={(v) => apply(() => backend.setPsHinting({ ...info.psHinting, [key]: num(v) }))} />
              </label>
            ); })}
          </div>
          <div className="fi-row">
            {([
              ["familyBlues", "Family blues", "The family's top zones and baseline as bottom, top pairs, such as -10, 0, 700, 710. All styles then round them alike at small sizes."],
              ["familyOtherBlues", "Family other blues", "The family's zones below the baseline as bottom, top pairs."],
              ["stemSnapH", "Stem snap H", "Horizontal stem widths for StemSnapH. Empty uses the masters' horizontal stems, or measures them from the glyphs."],
              ["stemSnapV", "Stem snap V", "Vertical stem widths for StemSnapV. Empty uses the masters' vertical stems, or measures them from the glyphs."],
            ] as const).map(([key, en, hintEn]) => { const label = t(en); return (
              <label key={key} className="info-field" title={t(hintEn)}><span className="k-caption muted">{label}</span>
                <Field label={label} value={(info.psHinting[key] ?? []).join(", ")} width={150} numeric={false} placeholder={key.startsWith("stem") ? t("From stems") : ""} onCommit={(v) => {
                  const list = numberList(v);
                  if (!list) { onError(t("{name}: enter numbers separated by commas.", { name: label })); return false; }
                  return apply(() => backend.setPsHinting({ ...info.psHinting, [key]: list.length ? list : undefined }));
                }} />
              </label>
            ); })}
          </div>
          <label className="check-row" title={t("Writes pairs of shallow curves, at most 20 units deep (such as cupped serifs), as flex hints, so they flatten at small sizes. OTF exports only.")}>
            <input type="checkbox" checked={!!info.psHinting.flex} onChange={(e) => apply(() => backend.setPsHinting({ ...info.psHinting, flex: e.target.checked || undefined }))} />
            <span className="k-body">{t("Flex hints")}</span>
            <span className="k-caption muted">{t("shallow curves in OTF exports")}</span>
          </label>
          <h3 className="k-label fi-sub">{t("Manual TrueType hinting")}</h3>
          <p className="k-caption muted">{t("Settings for the hints made with the TrueType Instructor. A master or an export style can set its own as custom parameters.")}</p>
          <TtSettings params={info.customParameters} masters={info.masters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />
          <div className="fi-hint-editor">
            <h3 className="k-body-strong">{t("Family zones")}</h3>
            <p className="k-caption muted">{t("Used by every style up to the size set above, so the family lines up at small sizes. Give as many zones as each master has, in the same order.")}</p>
            <TtZoneEditor masterId="" zones={info.ttFamilyZones} extras={false} masters={info.masters} apply={apply} />
          </div>
          <h3 className="k-label fi-sub">{t("Control instructions")}</h3>
          <p className="k-caption muted">{t("TTFAutohint control instructions, applied when exporting TrueType. One instruction per line.")}</p>
          <textarea
            className="notes-area control-area"
            aria-label={t("Control instructions")}
            spellCheck={false}
            defaultValue={info.controlInstructions}
            key={info.controlInstructions}
            placeholder={t("e.g. H point 0 yshift 0.5 @ 12")}
            onBlur={(e) => { const v = e.currentTarget.value; if (v !== info.controlInstructions) apply(() => backend.setControlInstructions(v)); }}
            onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.value = info.controlInstructions; e.currentTarget.blur(); } }}
          />
          <p className="k-caption muted">{t("Zones and stems under Masters guide PostScript hinting. For TrueType, ttfautohint ignores manual zones it can't use.")}</p>
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-grid">
          <div className="fi-head">
            <h2 id="fi-grid" className="k-subtitle">{t("Grid")}</h2>
            <span className="k-caption muted">{t("Snap points to a grid while drawing and dragging. Spacing 0 turns the grid off.")}</span>
          </div>
          <div className="fi-row">
            <label className="info-field" title={t("Distance between grid lines, in font units")}>
              <span className="k-caption muted">{t("Spacing")}</span>
              <Field label={t("Spacing")} value={info.grid?.spacing ?? 0} onCommit={(v) => {
                const n = num(v);
                if (!Number.isInteger(n) || n < 0 || n > 65535) { onError(t("{name}: enter a whole number.", { name: t("Spacing") })); return false; }
                return apply(() => backend.setGrid({ spacing: n, subdivision: info.grid?.subdivision || 1 }));
              }} />
            </label>
            <label className="info-field" title={t("Snap steps between two grid lines")}>
              <span className="k-caption muted">{t("Subdivision")}</span>
              <Field label={t("Subdivision")} value={info.grid?.subdivision ?? 1} onCommit={(v) => {
                const n = num(v);
                if (!Number.isInteger(n) || n < 0 || n > 65535) { onError(t("{name}: enter a whole number.", { name: t("Subdivision") })); return false; }
                return apply(() => backend.setGrid({ spacing: info.grid?.spacing ?? 0, subdivision: n }));
              }} />
            </label>
          </div>
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-keys">
          <div className="fi-head">
            <h2 id="fi-keys" className="k-subtitle">{t("Keyboard increments")}</h2>
            <span className="k-caption muted">{t("How far the arrow keys move a selection in the edit view, in font units.")}</span>
          </div>
          <div className="fi-row">
            {([["small", t("Arrow keys")], ["big", t("With Shift")], ["huge", t("With Ctrl")]] as const).map(([key, label]) => (
              <label key={key} className="info-field">
                <span className="k-caption muted">{label}</span>
                <Field label={t("Keyboard increment: {which}", { which: label })} value={info.keyboardIncrements[key]} onCommit={(v) => {
                  const n = num(v);
                  if (!Number.isFinite(n) || n <= 0 || n > 10000) { onError(t("{name}: enter a number above 0, up to 10000.", { name: label })); return false; }
                  return apply(() => backend.setKeyboardIncrements({ ...info.keyboardIncrements, [key]: n }));
                }} />
              </label>
            ))}
          </div>
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-switches">
          <div className="fi-head">
            <h2 id="fi-switches" className="k-subtitle">{t("Components and names")}</h2>
          </div>
          <label className="check-row check-row-wrap">
            <input type="checkbox" checked={info.disablesAutomaticAlignment} onChange={(e) => apply(() => backend.setOtherSwitches(e.target.checked, info.disablesNiceNames))} />
            <span className="k-body">{t("Disable automatic alignment")}</span>
            <span className="k-caption muted">{t("New components are placed by hand, not by their anchors. Components already in the font keep their own setting.")}</span>
          </label>
          <label className="check-row check-row-wrap">
            <input type="checkbox" checked={info.disablesNiceNames} onChange={(e) => apply(() => backend.setOtherSwitches(info.disablesAutomaticAlignment, e.target.checked))} />
            <span className="k-body">{t("Disable nice names")}</span>
            <span className="k-caption muted">{t("Exported fonts keep these glyph names; production names aren't used.")}</span>
          </label>
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-glyphs-version">
          <div className="fi-head">
            <h2 id="fi-glyphs-version" className="k-subtitle">{t(".glyphs format")}</h2>
            <span className="k-caption muted">{t("The version .glyphs files are saved in. Saving warns about anything the version can't hold.")}</span>
          </div>
          <label className="info-field">
            <span className="k-caption muted">{t("Format version")}</span>
            <select className="select" value={info.glyphsVersion} onChange={(e) => apply(() => backend.setGlyphsVersion(Number(e.target.value)))}>
              <option value={4}>{t("Glyphs {n}", { n: 4 })}</option>
              <option value={3}>{t("Glyphs {n}", { n: 3 })}</option>
              <option value={2}>{t("Glyphs {n}", { n: 2 })}</option>
            </select>
          </label>
        </section>

        <section className="fi-section" data-group="other" aria-labelledby="fi-palettes">
          <div className="fi-head">
            <h2 id="fi-palettes" className="k-subtitle">{t("Colour palettes")}</h2>
            <span className="k-caption muted">{t("Colours for colour layers (COLR and CPAL). Palette 1 is the default; others, such as one for dark backgrounds, have the same number of colours.")}</span>
            <span className="spacer" />
            {info.palettes.length > 0 && (
              <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setPalettes(info.palettes.map((p) => [...p, "#000000ff"])))}>
                <AddIcon size={14} /> {t("Add colour")}
              </button>
            )}
            <button className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.setPalettes(
              info.palettes.length ? [...info.palettes, [...info.palettes[0]]] : [["#e63946ff", "#1d3557ff"]],
            ))}>
              <AddIcon size={14} /> {t("Add palette")}
            </button>
          </div>
          {info.palettes.length === 0 ? (
            <p className="k-caption muted">{t("No palettes. Add one to draw colour glyphs: then use + Colour in the glyph editor.")}</p>
          ) : (
            <table className="fi-table">
              <thead><tr>
                <th>{t("Colour")}</th>
                {info.palettes.map((_, p) => (
                  <th key={p}>
                    {t("Palette {n}", { n: p + 1 })}
                    {p > 0 && (
                      <button className="icon-btn" aria-label={t("Remove palette {n}", { n: p + 1 })} title={t("Remove palette {n}", { n: p + 1 })}
                        onClick={() => apply(() => backend.setPalettes(info.palettes.filter((_, j) => j !== p)))}><CloseIcon size={12} /></button>
                    )}
                  </th>
                ))}
                <th aria-label={t("Actions")} />
              </tr></thead>
              <tbody>
                {info.palettes[0].map((_, c) => (
                  <tr key={c}>
                    <td className="k-caption muted">{c + 1}</td>
                    {info.palettes.map((pal, p) => (
                      <td key={p}>
                        <ColorCell value={pal[c]} label={t("Palette {p}, colour {c}", { p: p + 1, c: c + 1 })}
                          onCommit={(v) => apply(() => backend.setPalettes(info.palettes.map((q, j) => (j === p ? q.map((x, k) => (k === c ? v : x)) : q))))} />
                      </td>
                    ))}
                    <td>
                      <button className="icon-btn" aria-label={t("Remove colour {n}", { n: c + 1 })} title={t("Remove colour {n}", { n: c + 1 })} disabled={info.palettes[0].length === 1}
                        onClick={() => apply(() => backend.setPalettes(info.palettes.map((q) => q.filter((_, k) => k !== c))))}><CloseIcon size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {info.palettes.length > 0 && info.masters.length > 1 && (
            <div className="fi-master-palettes">
              <h3 className="k-label">{t("Per-master colours")}</h3>
              <p className="k-caption muted">{t("Give a master its own palette to make colour vary between masters in a variable font.")}</p>
              {info.masters.map((m) => {
                const override = info.masterPalettes[m.id];
                return (
                  <div key={m.id} className="fi-master-palette">
                    <label className="check-row">
                      <input type="checkbox" checked={!!override}
                        onChange={(e) => apply(() => backend.setMasterPalettes(m.id, e.target.checked ? info.palettes.map((p) => [...p]) : null))} />
                      <span className="k-body">{m.name}</span>
                    </label>
                    {override && (
                      <table className="fi-table">
                        <thead><tr>
                          <th>{t("Colour")}</th>
                          {override.map((_, p) => <th key={p}>{t("Palette {n}", { n: p + 1 })}</th>)}
                        </tr></thead>
                        <tbody>
                          {override[0].map((_, c) => (
                            <tr key={c}>
                              <td className="k-caption muted">{c + 1}</td>
                              {override.map((pal, p) => (
                                <td key={p}>
                                  <ColorCell value={pal[c]} label={t("{master}, palette {p}, colour {c}", { master: m.name, p: p + 1, c: c + 1 })}
                                    onCommit={(v) => apply(() => backend.setMasterPalettes(m.id, override.map((q, j) => (j === p ? q.map((x, k) => (k === c ? v : x)) : q))))} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
    {foreign && (
      <ForeignMasterDialog path={foreign.path} previews={foreign.previews} axes={info.axes}
        onCancel={() => setForeign(null)} onAdd={addForeign} />
    )}
    </FieldError.Provider>
  );
}
