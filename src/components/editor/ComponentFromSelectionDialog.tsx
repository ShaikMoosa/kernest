import { backend, errorMessage, type DocStatus, type LayerView, type Selection } from "../../lib/backend";
import { CloseIcon } from "../Icons";
import { t, translateMessage } from "../../lib/i18n";

interface Props {
  compFromSel: { name: string; error: string | null; busy: boolean; };
  setCompFromSel: React.Dispatch<React.SetStateAction<{ name: string; error: string | null; busy: boolean; } | null>>;
  chain: React.RefObject<Promise<void>>;
  glyph: string;
  masterId: string;
  currentSelection: () => Selection;
  accept: (l: LayerView, bgOverride?: boolean | undefined) => void;
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>;
  setCompSel: React.Dispatch<React.SetStateAction<Set<number>>>;
  onStructureChanged: ((s: DocStatus) => unknown) | undefined;
}

export function ComponentFromSelectionDialog({
  compFromSel,
  setCompFromSel,
  chain,
  glyph,
  masterId,
  currentSelection,
  accept,
  setSelection,
  setCompSel,
  onStructureChanged,
}: Props) {
  return (
    <div className="scrim" role="presentation">
      <form className="dialog component-from-selection" role="dialog" aria-modal="true" aria-labelledby="cfs-title"
        onSubmit={(e) => {
          e.preventDefault();
          const name = compFromSel.name.trim();
          setCompFromSel({ ...compFromSel, busy: true, error: null });
          chain.current = chain.current.then(async () => {
            try {
              const l = await backend.componentFromSelection(glyph, masterId, currentSelection(), name);
              accept(l);
              setSelection(new Set());
              setCompSel(new Set());
              setCompFromSel(null);
              onStructureChanged?.(l.status);
            } catch (err) {
              setCompFromSel((c) => c && { ...c, busy: false, error: translateMessage(errorMessage(err)) });
            }
          });
        }}>
        <header className="dialog-header">
          <h2 id="cfs-title" className="k-subtitle">{t("Component from Selection")} · <bdi>{glyph}</bdi></h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={() => setCompFromSel(null)}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <p className="k-caption muted">{t("The selected paths and components become a new glyph, and a component of it takes their place in every master. Start the name with _ to keep the new glyph out of exported fonts.")}</p>
          <label className="field">
            <span className="k-label">{t("New glyph name")}</span>
            <input className="text-input" autoFocus value={compFromSel.name} aria-invalid={!!compFromSel.error}
              onChange={(e) => setCompFromSel({ ...compFromSel, name: e.target.value, error: null })} />
          </label>
          {compFromSel.error && <p className="k-caption field-error" role="alert">{compFromSel.error}</p>}
        </div>
        <footer className="dialog-footer">
          <button type="button" className="btn btn-secondary" onClick={() => setCompFromSel(null)}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={compFromSel.busy || !compFromSel.name.trim()}>{t("Create")}</button>
        </footer>
      </form>
    </div>
  );
}
