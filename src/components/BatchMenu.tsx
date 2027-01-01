import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";

/** `perMaster`: the "All masters" switch changes what it does; the rest always reach every layer. */
const OPERATIONS: { id: string; label: string; perMaster?: boolean }[] = [
  { id: "correct-direction", label: "Correct Path Direction", perMaster: true },
  { id: "remove-overlap", label: "Remove Overlap", perMaster: true },
  { id: "tidy-up", label: "Tidy up Paths", perMaster: true },
  { id: "round-coordinates", label: "Round Coordinates", perMaster: true },
  { id: "to-cubic", label: "Convert to Cubic" },
  { id: "to-quadratic", label: "Convert to Quadratic" },
  { id: "decompose", label: "Decompose Components" },
  { id: "update-metrics", label: "Update Metrics" },
  { id: "set-anchors", label: "Set Anchors" },
  { id: "create-composite", label: "Create Composites" },
];

/**
 * Font View header "⋯" menu: Rename Glyphs… and the batch commands, which run one
 * edit over every selected glyph (they're unavailable until glyphs are selected).
 * With several masters, "All masters" (or holding Alt while choosing) runs the path
 * clean-ups on every master and brace layer, not only the active one.
 */
export function BatchMenu({ add, count, masters = 1, onRun, onRename, toggle, similar }: { /** "Add glyphs", where the view has no button for it. */ add?: () => void; /** Select similar (SMO-541). */ similar: { label: string; disabled?: boolean; onSelect: () => void }[]; /** A view switch kept in the menu. */ toggle: { label: string; checked: boolean; onChange: (on: boolean) => void }; count: number; masters?: number; onRun?: (operation: string, allMasters: boolean) => void; onRename?: () => void }) {
  const [open, setOpen] = useState(false);
  const [allMasters, setAllMasters] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="batch-wrap" ref={ref}>
      <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" aria-expanded={open} aria-label={t("Actions")} title={t("Actions")} onClick={() => setOpen((o) => !o)}>
        ⋯
      </button>
      {open && (
        <div className="batch-menu" role="menu" aria-label={t("Actions")}>
          {add && <>
            <button type="button" role="menuitem" className="batch-item" onClick={() => { setOpen(false); add(); }}>{t("+ Add glyphs")}</button>
            <hr className="batch-separator" />
          </>}
          <button type="button" role="menuitemcheckbox" aria-checked={toggle.checked} className="batch-item batch-check" onClick={() => toggle.onChange(!toggle.checked)}>
            <span className={`batch-checkmark${toggle.checked ? " is-on" : ""}`} aria-hidden="true">{toggle.checked ? "✓" : ""}</span>
            {toggle.label}
          </button>
          <hr className="batch-separator" />
          <p className="k-overline muted batch-heading">{t("Select similar")}</p>
          {similar.map((item) => (
            <button key={item.label} type="button" role="menuitem" className="batch-item" disabled={item.disabled} onClick={() => { setOpen(false); item.onSelect(); }}>
              {item.label}
            </button>
          ))}
          <hr className="batch-separator" />
          {onRename && (
            <button type="button" role="menuitem" className="batch-item" onClick={() => { setOpen(false); onRename(); }}>
              {t("Rename Glyphs…")}
            </button>
          )}
          {onRun && (
            <>
              {onRename && <hr className="batch-separator" />}
              <p className="k-overline muted batch-heading">{count ? t("Selected glyphs") : t("Select glyphs to run these")}</p>
              {masters > 1 && (
                <button type="button" role="menuitemcheckbox" aria-checked={allMasters} className="batch-item batch-check"
                  title={t("Run Correct Path Direction, Remove Overlap, Tidy up Paths and Round Coordinates on every master, not only the current one. Holding Alt while choosing does the same.")}
                  onClick={() => setAllMasters((a) => !a)}>
                  <span className={`batch-checkmark${allMasters ? " is-on" : ""}`} aria-hidden="true">{allMasters ? "✓" : ""}</span>
                  {t("All masters")}
                </button>
              )}
              {OPERATIONS.map((op) => (
                <button key={op.id} type="button" role="menuitem" className="batch-item" disabled={count === 0}
                  onClick={(e) => { setOpen(false); onRun(op.id, masters > 1 && (allMasters || e.altKey)); }}>
                  {t(op.label)}
                  {op.perMaster && masters > 1 && allMasters && <span className="k-caption muted batch-scope">{t("all masters")}</span>}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
