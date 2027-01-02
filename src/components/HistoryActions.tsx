import { clicked } from "../lib/keyHints";
import { t } from "../lib/i18n";
import { undoLabel } from "../menus";
import type { DocStatus } from "../lib/backend";

interface Props {
  status: DocStatus;
  /** Whether the font has a file to be saved in yet. */
  hasFile: boolean;
  undoShortcut?: string;
  redoShortcut?: string;
  onUndo: () => void;
  onRedo: () => void;
}

const arrow = (d: string) => (
  <svg className="history-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** The save state, Undo and Redo in the top bar. */
export function HistoryActions({ status, hasFile, undoShortcut, redoShortcut, onUndo, onRedo }: Props) {
  const named = (label: string, shortcut?: string) => (shortcut ? `${label} (${shortcut})` : label);
  const undo = undoLabel(false, status.undo);
  const redo = undoLabel(true, status.redo);
  const unchanged = hasFile ? t("Saved") : t("Not saved yet");
  return (
    <>
      <span className="save-state k-caption muted">{status.dirty ? t("Edited") : unchanged}</span>
      <button type="button" className="icon-btn" aria-label={undo} title={named(undo, undoShortcut)} disabled={!status.canUndo} onClick={(e) => { clicked("undo", undoShortcut ?? "", e); onUndo(); }}>{arrow("M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3")}</button>
      <button type="button" className="icon-btn" aria-label={redo} title={named(redo, redoShortcut)} disabled={!status.canRedo} onClick={(e) => { clicked("redo", redoShortcut ?? "", e); onRedo(); }}>{arrow("M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3")}</button>
    </>
  );
}
