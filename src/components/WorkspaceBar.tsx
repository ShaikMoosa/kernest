import { Segmented } from "./ui/Segmented";
import { t } from "../lib/i18n";
import type { Workspace } from "../lib/workspaces";

/** Glyphs / Draw / Space / Masters / Font, in the middle of the top bar. */
export function WorkspaceBar({ current, onOpen }: { current: Workspace | null; onOpen: (workspace: Workspace) => void }) {
  return (
    <nav className="workspace-bar" aria-label={t("Workspace")}>
      <Segmented<Workspace | "none"> label={t("Workspace")} value={current ?? "none"} onChange={(to) => { if (to !== "none") onOpen(to); }} options={[
        { value: "glyphs", label: t("Glyphs") },
        { value: "draw", label: t("Draw") },
        { value: "space", label: t("Space|workspace") },
        { value: "masters", label: t("Masters") },
        { value: "font", label: t("Font") },
      ]} />
    </nav>
  );
}
