// The inputs of Font settings, shared by its pages.
import { useContext, useState } from "react";
import { backend, type CustomParameter, type FontInfo, type FontNames } from "../../lib/backend";
import { FieldError, TEXT_TOKENS, num } from "../../lib/fontFields";
import { t } from "../../lib/i18n";
import { CloseIcon } from "../Icons";

/** Saves a change to the font; false when it was refused. */
export type Apply = (task: () => Promise<FontInfo>) => Promise<boolean>;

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

/** A text/number input that commits on Enter or blur and reverts on Escape. */
export function Field({ value, onCommit, width = 72, mono = true, label, numeric = true, placeholder }: {
  /** Returning (a promise of) false means the value was refused: the field shows the old one again. */
  value: string | number; onCommit: (v: string) => unknown; width?: number | string; mono?: boolean; label: string; numeric?: boolean;
  /** Shown when empty; a numeric field with a placeholder accepts empty (meaning automatic). */
  placeholder?: string;
}) {
  const shown = String(value);
  const [text, setText] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) { setSeen(shown); setText(shown); }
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

/** Font Info › Date (SMO-32): a UTC date and time with a Now button; empty means the export time. */
export function DateField({ value, onCommit }: { value: string | null; onCommit: (v: string | null) => unknown }) {
  // datetime-local wants "YYYY-MM-DDTHH:MM:SS"; the stored value adds a Z.
  const shown = value ? value.replace(/Z$/, "") : "";
  const [draft, setDraft] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) { setSeen(shown); setDraft(shown); }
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

/** The family name and its values in other languages. */
export function FamilyNameFields({ info, apply, width }: { info: FontInfo; apply: Apply; width: number | string }) {
  return (
    <>
      <Field label={t("Family name")} value={info.familyName} width={width} mono={false} numeric={false}
        onCommit={(v) => apply(() => backend.setFontInfo(v, info.unitsPerEm, info.versionMajor, info.versionMinor))} />
      <LocalizedFamily names={info.localizedFamilyNames ?? {}} onSave={(names) => apply(() => backend.setLocalizedFamilyNames(names))} />
    </>
  );
}

/** Units per em, and "Scale the font to". */
export function UpmFields({ info, apply }: { info: FontInfo; apply: Apply }) {
  const onError = useContext(FieldError);
  return (
    <>
      <Field label={t("Units per em")} value={info.unitsPerEm} onCommit={(v) => {
        const upm = num(v);
        if (!Number.isInteger(upm) || upm < 16 || upm > 16384) { onError(t("Units per em must be a whole number between 16 and 16384.")); return false; }
        return apply(() => backend.setFontInfo(info.familyName, upm, info.versionMajor, info.versionMinor));
      }} />
      <span className="k-caption muted" title={t("Outlines, metrics and kerning are scaled with it. You can undo this.")}>{t("Scale the font to")}</span>
      <Field label={t("Scale the font to")} value="" width={72} placeholder="2000" onCommit={(v) => (v.trim() ? apply(() => backend.scaleUpm(Math.round(num(v)))) : undefined)} />
    </>
  );
}

export function VersionField({ info, apply, width }: { info: FontInfo; apply: Apply; width?: number | string }) {
  const onError = useContext(FieldError);
  return (
    <Field label={t("Version")} value={`${info.versionMajor}.${String(info.versionMinor).padStart(3, "0")}`} numeric={false} width={width}
      onCommit={(v) => {
        const m = v.trim().match(/^(\d+)(?:\.(\d+))?$/);
        if (!m) { onError(t("Write the version as major.minor, e.g. 1.002.")); return false; }
        return apply(() => backend.setFontInfo(info.familyName, info.unitsPerEm, Number(m[1]), Number(m[2] ?? 0)));
      }} />
  );
}

/** One name of the font (designer, licence…), with its values in other languages. */
export function NameField({ info, apply, id, label, width }: { info: FontInfo; apply: Apply; id: keyof FontNames; label: string; width: number | string }) {
  const nameId = NAME_IDS[id];
  return (
    <label className="info-field"><span className="k-caption muted">{label}</span>
      <Field label={label} value={info.names[id]} width={width} mono={false} numeric={false}
        onCommit={(v) => apply(() => backend.setFontNames({ ...info.names, [id]: v }))} />
      {nameId !== undefined && <Localized id={nameId} label={label} params={info.customParameters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />}
    </label>
  );
}

/** What the text tokens are and what the export fills them with. */
export function TokensHelp() {
  return (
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
  );
}
