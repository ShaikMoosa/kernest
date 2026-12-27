// SMO-537 · The top of the new layout's Font tech page: what the page is, and
// where the masters' alignment zones and stems are.
import { Fragment } from "react";
import type { MasterView } from "../../lib/backend";
import { t, tn } from "../../lib/i18n";

export function TechHead({ masters, onMasters }: { masters: MasterView[]; onMasters: () => void }) {
  return (
    <Fragment>
      <div className="ft-head ft-wide" data-group="tech">
        <h2 className="k-subtitle">{t("Font tech")}</h2>
        <p className="k-caption muted">{t("You can ship a font without touching this page")}</p>
      </div>
      <section className="fi-section ft-zones" data-group="tech" aria-labelledby="ft-zones">
        <div className="fi-head">
          <h2 id="ft-zones" className="k-subtitle">{t("Alignment zones and stems")}</h2>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary btn-sm" onClick={onMasters}>{t("Open Masters and axes")}</button>
        </div>
        <ul>
          {masters.map((m) => (
            <li key={m.id} className="k-body">
              {m.name}: {tn(m.alignmentZones.length, "{n} zone", "{n} zones")}, {tn(m.stems.length, "{n} stem", "{n} stems")}
            </li>
          ))}
        </ul>
        <p className="k-caption muted">{t("PostScript and TrueType zones are set for each master.")}</p>
      </section>
    </Fragment>
  );
}
