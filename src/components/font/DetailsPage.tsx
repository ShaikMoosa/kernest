// The Details page (SMO-537): what people see in their font menu.
import { useEffect, useState } from "react";
import { backend, type FontInfo, type FontNames } from "../../lib/backend";
import { askUser } from "../../lib/confirm";
import { t, tn } from "../../lib/i18n";
import { embedding, withEmbedding } from "../../lib/os2Params";
import { useFace } from "../../lib/useFace";
import { Segmented } from "../ui/Segmented";
import { Docked } from "./FontPage";
import { DateField, FamilyNameField, Localized, LocalizedFamily, NAME_IDS, NameField, TokensHelp, VersionField, type Apply } from "./fields";

/** Installed fonts shown around this one, as neighbours in a menu. */
const MENU_FONTS = [["Candara", "Candara"], ["Lucida", "Lucida Sans Unicode"]];

/** The SIL Open Font License, as a font's name table states it. */
const OFL = {
  license: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org",
  licenseUrl: "https://openfontlicense.org",
};

type Kind = "ofl" | "commercial" | "custom" | "";

/** The licence: which kind, its text unless it is the open one, copyright and embedding. */
function Licence({ info, apply, searching }: { info: FontInfo; apply: Apply; searching: boolean }) {
  // Nothing in the font tells Commercial from Custom, so the button last picked is kept here.
  const [chosen, setChosen] = useState<Kind>("");
  const { license, licenseUrl } = info.names;
  const open = /SIL Open Font License/i.test(license);
  const kind: Kind = chosen === "custom" ? "custom" : open ? "ofl" : chosen === "commercial" ? "commercial" : license || licenseUrl ? "custom" : "";
  /** Puts other text in place, asking first when the person's own would go. */
  const replace = async (next: typeof OFL) => {
    const typed = [license, licenseUrl].filter((v) => v && v !== OFL.license && v !== OFL.licenseUrl);
    if (typed.length && !(await askUser({
      title: t("Replace the licence text?"),
      message: t("This goes: {values}. You can undo this.", { values: typed.join(" · ") }),
      okLabel: t("Replace"),
      danger: true,
    }))) return false;
    if (license === next.license && licenseUrl === next.licenseUrl) return true;
    return apply(() => backend.setFontNames({ ...info.names, ...next }));
  };
  const pick = async (next: Kind) => {
    if (next === kind) return;
    if (next === "ofl" && !open && !(await replace(OFL))) return;
    if (next === "commercial" && !(await replace({ license: "", licenseUrl: "" }))) return;
    setChosen(next);
  };
  const name = (id: keyof FontNames, label: string, find?: string) => <NameField info={info} apply={apply} id={id} label={label} width="100%" find={find} />;

  return (
    <section className="fi-section" data-group="general" aria-labelledby="fd-license" data-find={[t("License"), t("License URL"), t("Licence text"), t("Licence website")].join(" ")}>
      <h3 id="fd-license" className="k-subtitle">{t("Licence")}</h3>
      <Segmented label={t("Licence")} value={kind} onChange={pick}
        options={[{ value: "ofl", label: t("Open (OFL)") }, { value: "commercial", label: t("Commercial") }, { value: "custom", label: t("Custom") }]} />
      {(searching || kind === "commercial" || kind === "custom") && (
        <>
          {name("license", t("Licence text"))}
          {name("licenseUrl", t("Licence website"))}
        </>
      )}
      {name("copyright", t("Copyright"))}
      <label className="fd-embed"><span className="k-body">{t("May be embedded in documents")}</span>
        <select className="select" value={embedding(info.customParameters)}
          onChange={(e) => apply(() => backend.setCustomParameters(withEmbedding(info.customParameters, Number(e.target.value))))}>
          <option value={0}>{t("No limits")}</option>
          <option value={2}>{t("Preview and print only")}</option>
          <option value={3}>{t("Editing allowed")}</option>
          <option value={1}>{t("Not allowed")}</option>
        </select>
      </label>
    </section>
  );
}

/** The day the font was made; the time it holds stays. */
function Released({ value, apply }: { value: string; apply: Apply }) {
  const saved = value.slice(0, 10);
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) { setSeen(saved); setDraft(saved); }
  const save = async (day: string) => {
    if (day === saved) return;
    const date = day ? `${day}T${value.slice(11, 19) || "00:00:00"}Z` : null;
    if (!(await apply(() => backend.setFontDate(date)))) setDraft(saved);
  };
  // A year half typed reads as 0002 or 0020, so only a year fonts can hold is
  // saved at once. Anything else waits until the box is left.
  return (
    <input type="date" className="metric-input text-field" value={draft}
      onChange={(e) => { const day = e.target.value; setDraft(day); if (day >= "1904") save(day); }}
      onBlur={() => save(draft)} />
  );
}

export function DetailsPage({ info, apply, searching }: { info: FontInfo; apply: Apply; searching: boolean }) {
  const name = (id: keyof FontNames, label: string, find?: string) => <NameField info={info} apply={apply} id={id} label={label} width="100%" find={find} />;
  return (
    <div className="fd-grid">
      <section className="fi-section" data-group="general" aria-labelledby="fd-name">
        <h3 id="fd-name" className="k-subtitle">{t("Name")}</h3>
        <label className="info-field"><span className="k-caption muted">{t("Family name")}</span>
          <FamilyNameField info={info} apply={apply} width="100%" />
        </label>
        <div className="fd-pair">
          <label className="info-field"><span className="k-caption muted">{t("Version")}</span>
            <VersionField info={info} apply={apply} />
          </label>
          <label className="info-field"><span className="k-caption muted">{t("Released")}</span>
            <Released value={info.date ?? ""} apply={apply} />
          </label>
        </div>
        <div className="info-field"><span className="k-caption muted">{t("Name in other languages")}</span>
          <LocalizedFamily names={info.localizedFamilyNames ?? {}} onSave={(names) => apply(() => backend.setLocalizedFamilyNames(names))} />
          <span className="k-caption muted">{t("Optional. Add one for each language.")}</span>
        </div>
      </section>
      <section className="fi-section" data-group="general" aria-labelledby="fd-people">
        <h3 id="fd-people" className="k-subtitle">{t("People")}</h3>
        <div className="fd-pair">
          {name("designer", t("Designer"))}
          {name("designerUrl", t("Designer website"), t("Designer URL"))}
          {name("manufacturer", t("Company"), t("Manufacturer"))}
          {name("manufacturerUrl", t("Company website"), t("Manufacturer URL"))}
        </div>
      </section>
      <Licence info={info} apply={apply} searching={searching} />
      <section className="fi-section" data-group="general" aria-labelledby="fd-text">
        <h3 id="fd-text" className="k-subtitle">{t("Description")}</h3>
        <textarea className="notes-area fd-description" aria-label={t("Description")} placeholder={t("A short description for font libraries")}
          defaultValue={info.names.description} key={info.names.description}
          onBlur={(e) => { const v = e.currentTarget.value; if (v !== info.names.description) apply(() => backend.setFontNames({ ...info.names, description: v })); }}
          onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.value = info.names.description; e.currentTarget.blur(); } }} />
        {name("sampleText", t("Sample text"))}
      </section>
    </div>
  );
}

/** Everything else the name and OS/2 tables say about the font. */
function ExpertNames({ info, apply, searching }: { info: FontInfo; apply: Apply; searching: boolean }) {
  const name = (id: keyof FontNames, label: string) => <NameField info={info} apply={apply} id={id} label={label} width="100%" />;
  const fields: [keyof FontNames, string][] = [
    ["copyright", t("Copyright")], ["trademark", t("Trademark")], ["manufacturer", t("Company")], ["designer", t("Designer")], ["description", t("Description")],
    ["manufacturerUrl", t("Company website")], ["designerUrl", t("Designer website")], ["license", t("Licence text")], ["licenseUrl", t("Licence website")], ["sampleText", t("Sample text")],
  ];
  return (
    <details className="fd-expert" open={searching || undefined}>
      <summary><span className="k-body-strong">{t("Expert names")}</span><span className="k-caption muted">{t("name table, OS/2, vendor ID")}</span></summary>
      <div className="fd-expert-body">
        {name("vendorId", t("Vendor ID"))}
        {name("trademark", t("Trademark"))}
        <DateField value={info.date ?? null} onCommit={(v) => apply(() => backend.setFontDate(v))} />
        {fields.map(([id, label]) => <Localized key={id} id={NAME_IDS[id]!} label={label} named params={info.customParameters} onSave={(list) => apply(() => backend.setCustomParameters(list))} />)}
        <p className="k-caption muted">{t("These names go into the exported font's name table. Leave a field empty to leave it out.")}</p>
        <TokensHelp />
      </div>
    </details>
  );
}

/** A font that can't be built yet just shows the name in the app's own type. */
const ignore = () => {};

/** Beside the page: the name as a font menu shows it, and what is still missing. */
export function DetailsAside({ info, apply, version, searching, onError }: {
  info: FontInfo; apply: Apply; version: number; searching: boolean; onError: (e: unknown) => void;
}) {
  const [undrawn, setUndrawn] = useState(0);
  // Letters of the name still to draw would show as blanks.
  const [blank, setBlank] = useState(true);
  const family = useFace(info.defaultMasterId, undefined, version, true, ignore);
  useEffect(() => {
    let live = true;
    backend.fontView(info.defaultMasterId).then((v) => {
      // Spaces have nothing to draw, and a composite draws with its components.
      if (!live) return;
      const empty = v.glyphs.filter((g) => g.export && !g.svg && !g.components?.length && !(g.character && /\s/.test(g.character)));
      setUndrawn(empty.length);
      setBlank([...info.familyName].some((c) => empty.some((g) => g.character === c)));
    }, onError);
    return () => { live = false; };
  }, [info.defaultMasterId, info.familyName, version, onError]);
  const named = !!info.familyName.trim();
  const checks: [boolean, string][] = [
    [named, named ? t("Family name") : t("No family name")],
    [true, t("Version")],
  ];
  if (!info.names.designer.trim()) checks.push([false, t("No designer")]);
  if (!info.names.license.trim()) checks.push([false, t("No licence")]);
  if (undrawn > 0) checks.push([false, tn(undrawn, "{n} letter not drawn", "{n} letters not drawn")]);
  return (
    <Docked group="general" label={t("In a font menu")} className="fd-aside">
      <h2 className="k-body-strong">{t("In a font menu")}</h2>
      <ul className="fd-menu">
        <li style={{ fontFamily: MENU_FONTS[0][1] }}>{MENU_FONTS[0][0]}</li>
        <li className="is-selected" style={family && !blank ? { fontFamily: `"${family}"` } : undefined}>{info.familyName}</li>
        <li style={{ fontFamily: MENU_FONTS[1][1] }}>{MENU_FONTS[1][0]}</li>
      </ul>
      <h2 className="k-body-strong">{t("Ready to export")}</h2>
      <ul className="fd-ready">
        {checks.map(([ok, text]) => <li key={text} className="k-body"><span className={ok ? "is-ok" : ""} aria-hidden="true">{ok ? "✓" : "!"}</span> {text}</li>)}
      </ul>
      <ExpertNames info={info} apply={apply} searching={searching} />
    </Docked>
  );
}
