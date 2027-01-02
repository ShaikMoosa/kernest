// The Details page (SMO-537): what people see in their font menu.
import { useEffect, useState } from "react";
import { backend, type FontInfo, type FontNames } from "../../lib/backend";
import { t, tn } from "../../lib/i18n";
import { useFace } from "../../lib/useFace";
import { Docked } from "./FontPage";
import { DateField, FamilyNameFields, NameField, TokensHelp, UpmFields, VersionField, type Apply } from "./fields";

/** Installed fonts shown around this one, as neighbours in a menu. */
const MENU_FONTS = ["Arial", "Georgia"];

export function DetailsPage({ info, apply }: { info: FontInfo; apply: Apply }) {
  const name = (id: keyof FontNames, label: string) => <NameField info={info} apply={apply} id={id} label={label} width="100%" />;
  return (
    <div className="fd-grid">
      <section className="fi-section" data-group="general" aria-labelledby="fd-name">
        <h2 id="fd-name" className="k-subtitle">{t("Name")}</h2>
        <label className="info-field"><span className="k-caption muted">{t("Family name")}</span>
          <FamilyNameFields info={info} apply={apply} width="100%" />
        </label>
        <div className="fi-row fi-row-top">
          <label className="info-field"><span className="k-caption muted">{t("Version")}</span>
            <VersionField info={info} apply={apply} />
          </label>
          <DateField value={info.date ?? null} onCommit={(v) => apply(() => backend.setFontDate(v))} />
        </div>
        <label className="info-field"><span className="k-caption muted">{t("Units per em")}</span>
          <span className="row"><UpmFields info={info} apply={apply} /></span>
        </label>
      </section>
      <section className="fi-section" data-group="general" aria-labelledby="fd-people">
        <h2 id="fd-people" className="k-subtitle">{t("People")}</h2>
        {name("designer", t("Designer"))}
        {name("designerUrl", t("Designer URL"))}
        {name("manufacturer", t("Manufacturer"))}
        {name("manufacturerUrl", t("Manufacturer URL"))}
      </section>
      <section className="fi-section" data-group="general" aria-labelledby="fd-license">
        <h2 id="fd-license" className="k-subtitle">{t("License")}</h2>
        {name("license", t("License"))}
        {name("licenseUrl", t("License URL"))}
        {name("copyright", t("Copyright"))}
        {name("trademark", t("Trademark"))}
      </section>
      <section className="fi-section" data-group="general" aria-labelledby="fd-text">
        <h2 id="fd-text" className="k-subtitle">{t("Description and sample")}</h2>
        {name("description", t("Description"))}
        {name("sampleText", t("Sample text"))}
        <p className="k-caption muted">{t("These names go into the exported font's name table. Leave a field empty to leave it out.")}</p>
        <TokensHelp />
      </section>
      <section className="fi-section" data-group="general" aria-labelledby="fd-expert">
        <h2 id="fd-expert" className="k-subtitle">{t("Expert names")}</h2>
        {name("vendorId", t("Vendor ID"))}
      </section>
    </div>
  );
}

/** A font that can't be built yet just shows the name in the app's own type. */
const ignore = () => {};

/** Beside the page: the name as a font menu shows it, and what is still missing. */
export function DetailsAside({ info, version, onError }: { info: FontInfo; version: number; onError: (e: unknown) => void }) {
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
  const missing = [
    !info.familyName.trim() && t("No family name"),
    !info.names.designer.trim() && t("No designer"),
    !info.names.license.trim() && t("No license"),
    undrawn > 0 && tn(undrawn, "{n} glyph not drawn", "{n} glyphs not drawn"),
  ].filter((x): x is string => !!x);
  return (
    <Docked group="general" label={t("In a font menu")} className="fd-aside">
      <h2 className="k-body-strong">{t("In a font menu")}</h2>
      <ul className="fd-menu">
        <li style={{ fontFamily: MENU_FONTS[0] }}>{MENU_FONTS[0]}</li>
        <li className="is-selected" style={family && !blank ? { fontFamily: `"${family}"` } : undefined}>{info.familyName}</li>
        <li style={{ fontFamily: MENU_FONTS[1] }}>{MENU_FONTS[1]}</li>
      </ul>
      <h2 className="k-body-strong">{t("Ready to export")}</h2>
      {missing.length === 0 ? <p className="k-caption muted">✓ {t("Nothing is missing.")}</p> : (
        <ul className="fd-missing">{missing.map((m) => <li key={m} className="k-caption"><span aria-hidden="true">!</span> {m}</li>)}</ul>
      )}
    </Docked>
  );
}
