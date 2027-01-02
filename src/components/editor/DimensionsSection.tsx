import { backend, type DocStatus, type PaletteInfo } from "../../lib/backend";
import { type EditPath } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { selectionSpan, stemMatches } from "../../lib/fitTension";
import { DimensionsNotepad } from "../DimensionsNotepad";

interface Props {
  dimensionsOpen: boolean;
  setDimensionsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paths: EditPath[];
  selection: Set<string>;
  paletteInfo: PaletteInfo | null;
  glyphs: { name: string; width: number; script?: string | undefined; }[];
  glyph: string;
  master: string;
  setPaletteInfo: React.Dispatch<React.SetStateAction<PaletteInfo | null>>;
  onCommitted: (status: DocStatus) => void;
  onError: (e: unknown) => void;
}

export function DimensionsSection({
  dimensionsOpen,
  setDimensionsOpen,
  paths,
  selection,
  paletteInfo,
  glyphs,
  glyph,
  master,
  setPaletteInfo,
  onCommitted,
  onError,
}: Props) {
  return (
    <div className="transform-panel dimensions-panel">
      <button type="button" className="transform-head" aria-expanded={dimensionsOpen} onClick={() => setDimensionsOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Dimensions")}
      </button>
      {dimensionsOpen && (() => {
        const span = selectionSpan(paths, selection);
        if (!paletteInfo) return <p className="k-caption muted stroke-note">{t("Loading…")}</p>;
        const script = glyphs.find((g) => g.name === glyph)?.script?.toLowerCase() || "latin";
        const notesMaster = paletteInfo.masters.find((m) => m.id === master);
        const anyStems = paletteInfo.masters.some((m) => m.stems.length > 0);
        return (
          <div className="dimensions-body">
            {notesMaster && (
              <DimensionsNotepad dimensions={paletteInfo.dimensions} masterId={notesMaster.id} masterName={notesMaster.name} script={script}
                onSet={(masterId, name, value) => {
                  backend.setDimension(masterId, script, name, value).then((info) => { setPaletteInfo(info); onCommitted(info.status); }, onError);
                }} />
            )}
            {anyStems && (
              <>
                <p className="k-caption">{t("Master stems")}</p>
                <table className="dimensions-table">
                  <tbody>
                    {paletteInfo.masters.map((m) => (
                      <tr key={m.id} className={m.id === master ? "is-current" : undefined}>
                        <th scope="row" className="k-caption">{m.name}</th>
                        <td>
                          {m.stems.map((st, i) => {
                            const match = m.id === master && stemMatches(st, span);
                            return (
                              <span key={i} className={`pill stem-pill${match ? " is-match" : ""}`}
                                title={`${st.name} · ${st.horizontal ? t("horizontal") : t("vertical")}${match ? ` · ${t("matches the selection")}` : ""}`}>
                                {st.horizontal ? "H" : "V"} {st.value}{match ? " ✓" : ""}
                              </span>
                            );
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <output className="k-caption muted">
              {span ? t("Selection: ↔ {dx} · ↕ {dy}", { dx: Math.round(span.dx * 10) / 10, dy: Math.round(span.dy * 10) / 10 }) : t("Select two points to compare their distance with the stems.")}
            </output>
          </div>
        );
      })()}
    </div>
  );
}
