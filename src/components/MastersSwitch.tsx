import { t } from "../lib/i18n";
import { Segmented } from "./ui/Segmented";

export type MastersView = "edit" | "compare";

/** The Masters screens: drawing the masters side by side, or the list of what doesn't match. */
export function MastersSwitch({ value, onChange }: { value: MastersView; onChange: (value: MastersView) => void }) {
  return (
    <div className="masters-switch">
      <Segmented label={t("Masters view")} value={value} onChange={onChange} options={[{ value: "edit", label: t("Edit") }, { value: "compare", label: t("Compare") }]} />
    </div>
  );
}
