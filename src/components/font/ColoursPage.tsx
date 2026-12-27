// SMO-537 · The new layout's Colour palettes page: every palette with its
// colours and the font's colour letters drawn in them, one colour edited beside
// them, and a check that each colour can be read on its background.
import { useState, type ReactNode } from "react";
import type { ColorLayerView, FontInfo, GlyphSummary } from "../../lib/backend";
import { READABLE, contrast, rgba } from "../../lib/contrast";
import { t } from "../../lib/i18n";
import { ColorGlyph } from "../ColorGlyph";
import { AddIcon, CloseIcon } from "../Icons";
import { Segmented } from "../ui/Segmented";

/** The backgrounds a sample is drawn on, and checked against. */
const BACKGROUNDS = { light: "#ffffff", dark: "#17191f" } as const;
type Background = keyof typeof BACKGROUNDS;

/** Whether a layer paints with a palette entry. */
function uses(layer: ColorLayerView, colour: number): boolean {
  const paint = layer.paint;
  const painted = paint.type === "solid" ? paint.color === colour : paint.stops.some((s) => s.color === colour);
  return painted || layer.stroke?.color === colour;
}

interface Props {
  info: FontInfo;
  /** The font's glyphs in the shown master, for the samples. */
  glyphs: GlyphSummary[];
  onSave: (palettes: string[][]) => unknown;
  /** The swatch and hex field of one colour. */
  cell: (value: string, label: string, onCommit: (v: string) => unknown) => ReactNode;
  /** The masters' own palettes. */
  perMaster: ReactNode;
}

export function ColoursPage({ info, glyphs, onSave, cell, perMaster }: Props) {
  const palettes = info.palettes;
  const [picked, setPicked] = useState({ palette: 0, colour: 0 });
  // Which background each sample is on. The font doesn't keep this: the first
  // palette starts on white and the others on dark.
  const [chosen, setChosen] = useState<Record<number, Background>>({});
  const on = (p: number): Background => chosen[p] ?? (p === 0 ? "light" : "dark");
  const p = Math.min(picked.palette, palettes.length - 1);
  const c = Math.min(picked.colour, (palettes[0]?.length ?? 1) - 1);
  const coloured = glyphs.filter((g) => g.color?.length);
  const master = info.masters[0];
  const top = master?.metrics.ascender ?? 800;
  const height = top - (master?.metrics.descender ?? -200);
  const used = (colour: number) => coloured.filter((g) => g.color!.some((l) => uses(l, colour)));
  // Colours no letter uses are left out of the check, once there are letters.
  const checked = palettes.flatMap((palette, i) => palette.map((value, j) => ({ value, i, j })).filter(({ j }) => coloured.length === 0 || used(j).length > 0));
  const hard = checked.filter(({ value, i }) => contrast(value, BACKGROUNDS[on(i)]) < READABLE);

  const letter = (g: GlyphSummary, palette: string[], size: number) => (
    <svg key={g.name} width={Math.max(1, g.width) * (size / height)} height={size} viewBox={`0 ${-top} ${Math.max(1, g.width)} ${height}`} role="img" aria-label={g.name}>
      <ColorGlyph layers={g.color!} palette={palette} />
    </svg>
  );
  const set = (i: number, j: number, value: string) => onSave(palettes.map((q, k) => (k === i ? q.map((x, n) => (n === j ? value : x)) : q)));

  return (
    <section className="fc-page" data-group="colours" aria-labelledby="fc-title">
      <div className="fi-head">
        <div>
          <h2 id="fc-title" className="k-subtitle">{t("Colour palettes")}</h2>
          <p className="k-caption muted">{t("Shared by every colour letter in the font (COLR and CPAL)")}</p>
        </div>
        <span className="spacer" />
        {palettes.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSave(palettes.map((q) => [...q, "#000000ff"]))}>
            <AddIcon size={14} /> {t("Add colour")}
          </button>
        )}
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(palettes.length ? [...palettes, [...palettes[0]]] : [["#e63946ff", "#1d3557ff"]])}>
          <AddIcon size={14} /> {t("Add palette")}
        </button>
      </div>

      {palettes.length === 0 ? (
        <div className="fi-section fs-empty">
          <p className="k-body">{t("No palettes. Add one to draw colour glyphs: then use + Colour in the glyph editor.")}</p>
        </div>
      ) : (
        <div className="fs-body">
          <div className="ff-main">
            {palettes.map((palette, i) => (
              <section key={i} className="fi-section fc-palette" aria-label={t("Palette {n}", { n: i + 1 })}>
                <div className="fi-head">
                  <h3 className="k-subtitle">{t("Palette {n}", { n: i + 1 })}</h3>
                  {i === 0 && <span className="k-caption muted">{t("Default")}</span>}
                  <span className="spacer" />
                  <Segmented label={t("Background for palette {n}", { n: i + 1 })} options={[{ value: "light", label: t("On white") }, { value: "dark", label: t("On dark") }]}
                    value={on(i)} onChange={(v) => setChosen({ ...chosen, [i]: v as Background })} />
                  {i > 0 && (
                    <button type="button" className="icon-btn" aria-label={t("Remove palette {n}", { n: i + 1 })} title={t("Remove palette {n}", { n: i + 1 })}
                      onClick={() => { setChosen({}); onSave(palettes.filter((_, k) => k !== i)); }}><CloseIcon size={14} /></button>
                  )}
                </div>
                <div className="fc-swatches">
                  {palette.map((value, j) => (
                    <button key={j} type="button" className="fc-swatch" aria-pressed={i === p && j === c}
                      aria-label={t("Palette {p}, colour {c}", { p: i + 1, c: j + 1 })} onClick={() => setPicked({ palette: i, colour: j })}>
                      <span style={{ background: value }} />
                      <code>{value.slice(0, 7)}</code>
                    </button>
                  ))}
                </div>
                <div className="fc-sample" dir="ltr" style={{ background: BACKGROUNDS[on(i)], color: BACKGROUNDS[on(i) === "light" ? "dark" : "light"] }}>
                  {coloured.length === 0
                    ? <span className="k-caption">{t("No colour letters yet. Use + Colour in the glyph editor.")}</span>
                    : coloured.slice(0, 8).map((g) => letter(g, palette, 56))}
                </div>
              </section>
            ))}

            <section className="fi-section" aria-labelledby="fc-contrast">
              <h3 id="fc-contrast" className="k-subtitle">{t("Contrast")}</h3>
              <p className="k-caption muted">{t("Checks each colour against its palette's background.")}</p>
              {hard.length === 0 ? <p className="k-caption fea-ok">{t("Every colour can be read.")}</p> : (
                <ul className="fc-checks">
                  {hard.map(({ value, i, j }) => (
                    <li key={`${i}:${j}`}>
                      <button type="button" className="fc-check" onClick={() => setPicked({ palette: i, colour: j })}>
                        <span className="fc-dot" style={{ background: value }} />
                        <span>{on(i) === "light" ? t("Palette {p}, colour {c} on white", { p: i + 1, c: j + 1 }) : t("Palette {p}, colour {c} on dark", { p: i + 1, c: j + 1 })}</span>
                        <em>{t("Hard to read")}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="fi-section" aria-labelledby="fc-where">
              <h3 id="fc-where" className="k-subtitle">{t("Where colour works")}</h3>
              <p className="k-caption">{t("Browsers and apps that support colour fonts show the colours. Everywhere else shows the plain one-colour letters.")}</p>
            </section>
            {perMaster}
          </div>

          <aside className="fi-section fs-side" aria-label={t("Colour {n}", { n: c + 1 })}>
            <h3 className="k-subtitle">{t("Colour {n}", { n: c + 1 })}</h3>
            <p className="k-caption muted">{t("Palette {n}", { n: p + 1 })}</p>
            {cell(palettes[p][c], t("Colour {n}", { n: c + 1 }), (v) => set(p, c, v))}
            <Opacity key={`${p}:${c}`} value={palettes[p][c]} onCommit={(v) => set(p, c, v)} />
            <h4 className="k-label">{t("Used by")}</h4>
            {used(c).length === 0 ? <p className="k-caption muted">{t("No letters use this colour.")}</p> : (
              <div className="fc-used" dir="ltr" style={{ background: BACKGROUNDS[on(p)], color: BACKGROUNDS[on(p) === "light" ? "dark" : "light"] }}>{used(c).slice(0, 12).map((g) => letter(g, palettes[p], 36))}</div>
            )}
            <button type="button" className="btn btn-secondary btn-sm" disabled={palettes[0].length === 1}
              onClick={() => onSave(palettes.map((q) => q.filter((_, k) => k !== c)))}>
              <CloseIcon size={14} /> {t("Remove colour {n}", { n: c + 1 })}
            </button>
          </aside>
        </div>
      )}
    </section>
  );
}

/** How solid a colour is, saved when the slider is let go. */
function Opacity({ value, onCommit }: { value: string; onCommit: (v: string) => unknown }) {
  const saved = Math.round(rgba(value)[3] * 100);
  const [percent, setPercent] = useState(saved);
  // A save or an undo moves the slider without rebuilding it, which would drop the keyboard focus.
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) { setSeen(saved); setPercent(saved); }
  const settle = () => { if (percent !== saved) onCommit(value.slice(0, 7) + Math.round(percent * 2.55).toString(16).padStart(2, "0")); };
  return (
    <label className="fs-slider">
      <span>{t("Opacity")}</span>
      <span className="k-code">{percent}%</span>
      <input type="range" min={0} max={100} value={percent} aria-label={t("Opacity")} onChange={(e) => setPercent(Number(e.target.value))} onPointerUp={settle} onKeyUp={settle} onBlur={settle} />
    </label>
  );
}
