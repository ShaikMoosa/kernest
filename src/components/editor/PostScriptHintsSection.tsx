import { type DocStatus, type Hint, type LayerView } from "../../lib/backend";
import { parseKey, type EditPath } from "../../lib/outline";
import { CloseIcon } from "../Icons";
import { t, tn } from "../../lib/i18n";
import { MetricField } from "../MetricField";
import { PsHintPanel } from "../PsHintPanel";
import { unlinked } from "../../lib/psHints";

interface Props {
  hintsOpen: boolean;
  setHintsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  layer: LayerView;
  setHints: (next: Hint[]) => void;
  editingBackground: boolean;
  selHints: number[];
  pickHints: (next: number[]) => void;
  onError: (e: unknown) => void;
  paths: EditPath[];
  selection: Set<string>;
  ascender: number;
  descender: number;
  version: number;
  setNoAutohint: (value: boolean) => void;
  autohint: () => void;
  onStructureChanged: ((s: DocStatus) => unknown) | undefined;
  onCommitted: (status: DocStatus) => void;
}

export function PostScriptHintsSection({
  hintsOpen,
  setHintsOpen,
  layer,
  setHints,
  editingBackground,
  selHints,
  pickHints,
  onError,
  paths,
  selection,
  ascender,
  descender,
  version,
  setNoAutohint,
  autohint,
  onStructureChanged,
  onCommitted,
}: Props) {
  return (
    <div className="transform-panel hints-panel">
      <button type="button" className="transform-head" aria-expanded={hintsOpen} onClick={() => setHintsOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Hints")}
        {layer.hints.length > 0 && <span className="k-caption muted">{tn(layer.hints.length, "{n} hint", "{n} hints")}</span>}
      </button>
      {hintsOpen && (
        <div className="transform-body hints-body">
          {layer.hints.length === 0 && (
            <p className="k-caption muted hints-note">
              {layer.autoHints.length > 0
                ? tn(layer.autoHints.length, "Automatic: {n} hint from the master's stems.", "Automatic: {n} hints from the master's stems.")
                : layer.noAutohint ? t("This glyph is never autohinted. Add hints here.")
                : t("No hints yet. Add stems in Font settings for automatic hints, or add hints here.")}
            </p>
          )}
          {layer.hints.map((h, i) => {
            // Typed numbers part a hint from its nodes.
            const patch = (p: Partial<Hint>) => setHints(layer.hints.map((x, j) => (j === i ? unlinked({ ...x, ...p }) : x)));
            const disabled = editingBackground || layer.glyphLocked;
            return (
              <div key={i} className={`hint-row${selHints.includes(i) ? " is-selected" : ""}`} onFocusCapture={() => pickHints([i])}>
                <select className="select" value={h.horizontal ? "h" : "v"} aria-label={t("Hint direction")} disabled={disabled}
                  onChange={(e) => patch({ horizontal: e.target.value === "h" })}>
                  <option value="h">{t("Horizontal")}</option>
                  <option value="v">{t("Vertical")}</option>
                </select>
                <MetricField onInvalid={onError} label={t("Position")} value={h.position} disabled={disabled} onCommit={(v) => patch({ position: v })} />
                <MetricField onInvalid={onError} label={t("Width")} value={h.width} disabled={disabled} onCommit={(v) => patch({ width: v, ...(v !== 0 ? { ghostTop: undefined } : {}) })} />
                {h.width === 0 && (
                  <button type="button" className="align-toggle is-manual" disabled={disabled}
                    title={t("Which edge this ghost hint marks")}
                    onClick={() => patch({ ghostTop: !h.ghostTop })}>
                    {h.horizontal ? (h.ghostTop ? t("Top") : t("Bottom")) : (h.ghostTop ? t("Right") : t("Left"))}
                  </button>
                )}
                <button type="button" className="icon-btn" aria-label={t("Remove hint")} title={t("Remove hint")} disabled={disabled}
                  onClick={() => setHints(layer.hints.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
              </div>
            );
          })}
          <PsHintPanel layer={layer} paths={paths} picked={[...selection].map(parseKey)} selected={selHints} onSelect={pickHints} onChange={setHints}
            middle={{ horizontal: (ascender + descender) / 2, vertical: layer.width / 2 }} disabled={editingBackground || !!layer.glyphLocked}
            version={version} open={hintsOpen} onNoAutohint={setNoAutohint} onAutohint={autohint} onFontChanged={(info) => (onStructureChanged ?? onCommitted)(info.status)} onError={onError} />
          <p className="k-caption muted hints-note">{t("Manual hints replace the automatic ones for this glyph. A width of 0 makes a ghost hint.")}</p>
        </div>
      )}
    </div>
  );
}
