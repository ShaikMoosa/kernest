// SMO-537 · The top of the Font tech page: what the page is, and whether anything
// on it has been set by hand.
import { t } from "../../lib/i18n";
import { FontHead } from "./FontPage";

export function TechHead({ plain }: { plain: boolean }) {
  return (
    <FontHead id="fp-tech" group="tech" className="ft-wide" title={t("Font tech")} subtitle={t("You can ship a font without touching this page")}>
      <span className={`ft-badge k-caption${plain ? " is-good" : ""}`}>{plain ? t("All automatic") : t("Some set by hand")}</span>
    </FontHead>
  );
}
