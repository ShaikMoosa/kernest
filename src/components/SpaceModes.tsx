import { t } from "../lib/i18n";
import { Segmented } from "./ui/Segmented";

export type SpaceMode = "words" | "pairs" | "groups";

/** The new layout's switch between the Space screens (SMO-536). */
export function SpaceModes({ mode, onChange }: { mode: SpaceMode; onChange: (mode: SpaceMode) => void }) {
  return (
    <Segmented<SpaceMode> label={t("Space|workspace")} value={mode} onChange={(to) => { if (to !== mode) onChange(to); }}
      options={[{ value: "words", label: t("Words") }, { value: "pairs", label: t("Pairs") }, { value: "groups", label: t("Groups") }]} />
  );
}
