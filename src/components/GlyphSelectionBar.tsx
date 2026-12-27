import { t, tn } from "../lib/i18n";
import { SelectionBar, type BarAction } from "./ui/SelectionBar";

interface Props {
  count: number;
  onEdit: () => void;
  onType: () => void;
  onBuildAccents?: () => void;
  onSetAnchors?: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCopy: (button: HTMLElement) => void;
  onMore: (button: HTMLElement) => void;
}

/** The actions for the selected glyphs, floating over the grid or list (SMO-535). */
export function GlyphSelectionBar({ count, onEdit, onType, onBuildAccents, onSetAnchors, onRename, onDuplicate, onDelete, onCopy, onMore }: Props) {
  const actions: BarAction[] = [
    { id: "edit", label: count > 1 ? t("Edit together") : t("Edit"), onSelect: onEdit },
    { id: "type", label: count > 1 ? t("Type with these") : t("Type with this"), onSelect: onType },
    ...(onBuildAccents ? [{ id: "accents", label: t("Build accents"), onSelect: onBuildAccents }] : []),
    ...(onSetAnchors ? [{ id: "anchors", label: t("Set Anchors"), onSelect: onSetAnchors }] : []),
    { id: "rename", label: t("Rename…"), separatorBefore: true, onSelect: onRename },
    { id: "duplicate", label: t("Duplicate"), onSelect: onDuplicate },
    { id: "copy", label: `${t("Copy")} ▾`, name: t("Copy"), menu: true, onSelect: onCopy },
    { id: "delete", label: t("Delete"), onSelect: onDelete },
    { id: "more", label: "⋯", name: t("More"), menu: true, onSelect: onMore },
  ];
  return (
    <div className="glyph-bar" title={t("F6 moves here from the glyphs, and back")}>
      <SelectionBar label={tn(count, "{n} glyph selected", "{n} glyphs selected")} actions={actions} />
    </div>
  );
}
