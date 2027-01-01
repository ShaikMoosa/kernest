// The Board's bar at the bottom: the editor's main tools, the zoom and View.
import { t } from "../lib/i18n";
import { TOOLS, type Tool } from "./EditToolbar";

const MAIN: { id: Tool | "text"; label: string }[] = [
  { id: "select", label: "Move" },
  { id: "pen", label: "Draw" },
  { id: "rect", label: "Shape" },
  { id: "text", label: "Text" },
  { id: "knife", label: "Cut" },
  { id: "measure", label: "Measure" },
];
/** The tools under ⋯. */
export const MORE_TOOLS: Tool[] = ["pencil", "ellipse", "pixel", "annotate", "rotate", "scale"];

interface Props {
  /** Nothing selected: the tools have no glyph to open. */
  idle: boolean;
  onTool: (tool: Tool) => void;
  onText: () => void;
  onMore: (button: HTMLElement) => void;
  onView: (button: HTMLElement) => void;
  zoom: number;
  onZoom: (percent: number) => void;
}

export function BoardToolbar({ idle, onTool, onText, onMore, onView, zoom, onZoom }: Props) {
  return (
    <div className="board-tools" role="toolbar" aria-label={t("Board tools")}>
      {MAIN.map(({ id, label }) => (
        <button key={id} type="button" className={`icon-btn${id === "select" ? " is-on" : ""}`} aria-pressed={id === "select" || undefined} aria-label={t(label)}
          title={id !== "select" && idle ? t("Select a glyph first") : t(label)} disabled={id !== "select" && idle}
          onClick={() => { if (id === "text") onText(); else if (id !== "select") onTool(id); }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            {id === "text" ? <path d="M5 7V5h14v2M12 5v14M9 19h6" /> : TOOLS.find((x) => x.id === id)!.icon}
          </svg>
        </button>
      ))}
      <button type="button" className="icon-btn" aria-label={t("More tools")} title={idle ? t("Select a glyph first") : t("More tools")} aria-haspopup="menu" disabled={idle} onClick={(e) => onMore(e.currentTarget)}>⋯</button>
      <span className="ui-selection-sep" aria-hidden="true" />
      <div className="board-zoom" role="group" aria-label={t("Zoom")}>
        <button type="button" className="icon-btn" aria-label={t("Zoom out")} title={t("Zoom out")} disabled={zoom <= 50} onClick={() => onZoom(zoom - 25)}>−</button>
        <output className="k-caption">{zoom}%</output>
        <button type="button" className="icon-btn" aria-label={t("Zoom in")} title={t("Zoom in")} disabled={zoom >= 300} onClick={() => onZoom(zoom + 25)}>+</button>
      </div>
      <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" onClick={(e) => onView(e.currentTarget)}>{t("View")} ▾</button>
    </div>
  );
}
