import { backend, type DocStatus, type LayerView } from "../../lib/backend";
import { t } from "../../lib/i18n";

interface Props {
  setAskPixelGlyph: React.Dispatch<React.SetStateAction<boolean>>;
  layer: LayerView;
  onStructureChanged: ((s: DocStatus) => unknown) | undefined;
  onCommitted: (status: DocStatus) => void;
  onError: (e: unknown) => void;
}

export function PixelGlyphDialog({
  setAskPixelGlyph,
  layer,
  onStructureChanged,
  onCommitted,
  onError,
}: Props) {
  return (
    <div className="scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setAskPixelGlyph(false)}>
      <div className="dialog dialog-sm" role="dialog" aria-modal="true" aria-labelledby="pixel-glyph-title">
        <header className="dialog-header">
          <h2 id="pixel-glyph-title" className="k-subtitle">{t("No glyph named “pixel”")}</h2>
        </header>
        <div className="dialog-body">
          <p className="k-body">{t("The pixel tool draws components of the “pixel” glyph. Create a {n} × {n} square?", { n: layer.grid?.spacing ?? 0 })}</p>
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={() => setAskPixelGlyph(false)}>{t("Cancel")}</button>
          <button type="button" className="btn btn-primary" autoFocus onClick={() => {
            setAskPixelGlyph(false);
            backend.addPixelGlyph(layer.grid?.spacing ?? 50).then((st) => (onStructureChanged ?? onCommitted)(st), onError);
          }}>{t("Add")}</button>
        </footer>
      </div>
    </div>
  );
}
