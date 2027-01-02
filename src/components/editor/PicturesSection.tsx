import { backend, type GlyphPicture, type LayerView } from "../../lib/backend";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";

interface Props {
  picturesOpen: boolean;
  setPicturesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pictures: GlyphPicture[];
  layer: LayerView;
  shownPicture: number | null;
  setShownPicture: React.Dispatch<React.SetStateAction<number | null>>;
  onError: (e: unknown) => void;
  pictureCall: (run: () => Promise<GlyphPicture[]>) => void;
  glyph: string;
  newPpem: number;
  setNewPpem: React.Dispatch<React.SetStateAction<number>>;
  addBitmap: () => Promise<void>;
  addSvgDrawing: () => Promise<void>;
}

export function PicturesSection({
  picturesOpen,
  setPicturesOpen,
  pictures,
  layer,
  shownPicture,
  setShownPicture,
  onError,
  pictureCall,
  glyph,
  newPpem,
  setNewPpem,
  addBitmap,
  addSvgDrawing,
}: Props) {
  return (
    <div className="transform-panel pictures-panel">
      <button type="button" className="transform-head" aria-expanded={picturesOpen} onClick={() => setPicturesOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Bitmaps and SVG")}
        {pictures.length > 0 && <span className="k-caption muted">{pictures.length}</span>}
      </button>
      {picturesOpen && (() => {
        const disabled = layer.glyphLocked;
        const sel = pictures.find((q) => (shownPicture === 0 ? q.kind === "svg" : q.ppem === shownPicture)) ?? null;
        const key = (q: GlyphPicture) => (q.kind === "svg" ? 0 : q.ppem);
        return (
          <div className="transform-body stroke-body">
            <p className="k-caption muted stroke-note">{t("Colour pictures for apps that show sbix bitmaps or SVG glyphs. The outline stays the fallback everywhere else.")}</p>
            {pictures.length > 0 && (
              <ul className="picture-list" role="listbox" aria-label={t("Bitmaps and SVG")}>
                {pictures.map((q) => (
                  <li key={q.kind + q.ppem} role="option" aria-selected={sel === q}
                    className={`picture-row${sel === q ? " is-selected" : ""}`}
                    onClick={() => setShownPicture(sel === q ? null : key(q))}>
                    <span className="k-body">{q.kind === "svg" ? t("SVG drawing") : t("Bitmap {n} px", { n: q.ppem })}</span>
                    <span className="k-caption muted" title={q.file}>{q.dataUrl ? q.path.split(/[\\/]/).pop() : t("Not found")}</span>
                  </li>
                ))}
              </ul>
            )}
            {sel && (
              <>
                {!sel.dataUrl && <p className="notice notice-warning k-caption">{t("Image not found: {file}", { file: sel.file })}</p>}
                <div className="part-scale">
                  {sel.kind === "bitmap" && (
                    <MetricField onInvalid={onError} label={t("Pixel size")} title={t("The bitmap's iColor size: a smaller size shows the picture larger.")} value={sel.ppem} disabled={disabled}
                      onCommit={(v) => {
                        const to = Math.max(1, Math.min(2048, Math.round(v)));
                        // A refused size leaves the selection where it was.
                        pictureCall(async () => {
                          const next = await backend.resizeGlyphBitmap(glyph, sel.ppem, to);
                          setShownPicture(to);
                          return next;
                        });
                      }} />
                  )}
                  <MetricField onInvalid={onError} label="X" value={sel.x} disabled={disabled} onCommit={(v) => pictureCall(() => backend.placeGlyphPicture(glyph, key(sel), v, sel.y))} />
                  <MetricField onInvalid={onError} label="Y" value={sel.y} disabled={disabled} onCommit={(v) => pictureCall(() => backend.placeGlyphPicture(glyph, key(sel), sel.x, v))} />
                  {sel.kind === "svg" && (
                    <MetricField onInvalid={onError} label={t("H")} value={sel.height} disabled={disabled || sel.height <= 0}
                      onCommit={(v) => { if (v > 0 && sel.height > 0) pictureCall(() => backend.placeGlyphPicture(glyph, 0, sel.x, sel.y, (sel.scale * v) / sel.height)); }} />
                  )}
                </div>
                <div className="hints-add">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!sel.dataUrl} onClick={() => revealItemInDir(sel.file).catch(onError)}>{t("Reveal")}</button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                    onClick={() => { pictureCall(() => backend.removeGlyphPicture(glyph, key(sel))); setShownPicture(null); }}>{t("Remove")}</button>
                </div>
              </>
            )}
            <div className="hints-add picture-add">
              <label className="k-caption muted" htmlFor="picture-ppem">{t("Pixel size")}</label>
              <input id="picture-ppem" className="metric-input" type="number" min={1} max={2048} value={newPpem}
                onChange={(e) => setNewPpem(Math.max(1, Math.min(2048, Math.round(Number(e.target.value) || 0))))} />
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => { addBitmap().catch(onError); }}>{t("Add Bitmap…")}</button>
            </div>
            <div className="hints-add">
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => { addSvgDrawing().catch(onError); }}>{pictures.some((q) => q.kind === "svg") ? t("Replace SVG…") : t("Add SVG…")}</button>
            </div>
            <p className="k-caption muted">{t("Export switches live in Font settings › Font tech › Custom parameters: Export sbix Table, SBIX to SVG and Color Layers to SVG.")}</p>
          </div>
        );
      })()}
    </div>
  );
}
