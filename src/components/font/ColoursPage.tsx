// SMO-537 · The Colour palettes page: a row a palette with its colours and the
// font's colour letters drawn in them, the picked colour edited beside them, and
// a check that each colour can be read on its background.
import { useState, type ReactNode } from "react";
import type { ColorLayerView, CustomParameter, FontInfo, GlyphSummary } from "../../lib/backend";
import { colourName, type ColourName } from "../../lib/colourNames";
import { askUser } from "../../lib/confirm";
import { READABLE, contrast, rgba } from "../../lib/contrast";
import { t } from "../../lib/i18n";
import { ColorGlyph } from "../ColorGlyph";
import { ContextMenu } from "../ContextMenu";
import { AddIcon, CloseIcon, MoreIcon } from "../Icons";
import { Switch } from "../ui/Switch";
import { Docked, FontHead } from "./FontPage";

/** The backgrounds a sample is drawn on, and checked against. */
const BACKGROUNDS = { light: "#ffffff", dark: "#17191f" } as const;
type Background = keyof typeof BACKGROUNDS;

const NAMES: Record<ColourName, () => string> = {
  Black: () => t("Black"), White: () => t("White"), Grey: () => t("Grey"), Red: () => t("Red"), Coral: () => t("Coral"),
  Orange: () => t("Orange"), Yellow: () => t("Yellow"), Green: () => t("Green"), Teal: () => t("Teal"), Blue: () => t("Blue"),
  Navy: () => t("Navy"), Purple: () => t("Purple"), Pink: () => t("Pink"), Brown: () => t("Brown"),
};
const nameOf = (value: string) => NAMES[colourName(value)]();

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
  /** Gives every master its own palettes, or takes them all away. */
  onPerMaster: (on: boolean) => unknown;
  onParameters: (list: CustomParameter[]) => unknown;
  /** Goes to where letters are picked and coloured. */
  onAddColour: () => void;
}

export function ColoursPage({ info, glyphs, onSave, cell, perMaster, onPerMaster, onParameters, onAddColour }: Props) {
  const palettes = info.palettes;
  const [picked, setPicked] = useState({ palette: 0, colour: 0 });
  // Which background each sample is on. The font doesn't keep this: the first
  // palette starts on white and the others on dark.
  const [chosen, setChosen] = useState<Record<number, Background>>({});
  const [menu, setMenu] = useState<{ x: number; y: number; palette: number } | null>(null);
  const on = (p: number): Background => chosen[p] ?? (p === 0 ? "light" : "dark");
  const paletteName = (p: number) => (p === 0 && on(p) === "light" ? t("Normal") : p === 1 && on(p) === "dark" ? t("Dark") : t("Palette {n}", { n: p + 1 }));
  const p = Math.min(picked.palette, palettes.length - 1);
  const c = Math.min(picked.colour, (palettes[0]?.length ?? 1) - 1);
  const coloured = glyphs.filter((g) => g.color?.length);
  const master = info.masters[0];
  const top = master?.metrics.ascender ?? 800;
  const height = top - (master?.metrics.descender ?? -200);
  const used = (colour: number) => coloured.filter((g) => g.color!.some((l) => uses(l, colour)));
  // Every hard colour, and for a palette without one, its weakest, which is good.
  // Colours no letter uses are left out, once there are letters.
  const checks = palettes.flatMap((palette, i) => {
    const all = palette
      .map((value, j) => ({ value, i, j, ratio: contrast(value, BACKGROUNDS[on(i)]) }))
      .filter(({ j }) => coloured.length === 0 || used(j).length > 0)
      .sort((a, b) => a.ratio - b.ratio);
    const hard = all.filter((x) => READABLE > x.ratio);
    return (hard.length ? hard : all.slice(0, 1)).map((x) => ({ ...x, hard: READABLE > x.ratio }));
  });
  const colours = (background: Background) => ({ background: BACKGROUNDS[background], color: BACKGROUNDS[background === "light" ? "dark" : "light"] });

  const letter = (g: GlyphSummary, size: number, palette?: string[]) => (
    <svg key={g.name} width={Math.max(1, g.width) * (size / height)} height={size} viewBox={`0 ${-top} ${Math.max(1, g.width)} ${height}`}>
      <title>{g.name}</title>
      {palette ? <ColorGlyph layers={g.color!} palette={palette} /> : <path d={g.svg} transform="scale(1,-1)" />}
    </svg>
  );
  const set = (i: number, j: number, value: string) => onSave(palettes.map((q, k) => (k === i ? q.map((x, n) => (n === j ? value : x)) : q)));
  /** A colour export switch is a custom parameter of the font; absent means `normal`. */
  const param = (name: string, normal: boolean) => {
    const found = info.customParameters.find((x) => x.name === name && !x.disabled);
    return found ? !["0", "false", "no"].includes(found.value.trim().toLowerCase()) : normal;
  };
  const setParam = (name: string, normal: boolean, value: boolean) => onParameters([
    ...info.customParameters.filter((x) => x.name !== name),
    ...(value === normal ? [] : [{ name, value: value ? "1" : "0" }]),
  ]);
  const ownColours = Object.keys(info.masterPalettes).length > 0;
  const togglePerMaster = async (value: boolean) => {
    if (!value && !(await askUser({
      title: t("Use the same colours in every master?"),
      message: t("The masters' own colours are removed. You can undo this."),
      okLabel: t("Remove"),
      danger: true,
    }))) return;
    onPerMaster(value);
  };

  return (
    <section className="fc-page" data-group="colours" aria-labelledby="fc-title" data-find={t("Per-master colours")}>
      <FontHead id="fc-title" title={t("Colour palettes")} subtitle={t("Shared by every colour letter in the font")}>
        {palettes.length > 0 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSave(palettes.map((q) => [...q, "#000000ff"]))}>
            <AddIcon size={14} /> {t("Colour")}
          </button>
        )}
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onSave(palettes.length ? [...palettes, [...palettes[0]]] : [["#e63946ff", "#1d3557ff"]])}>
          <AddIcon size={14} /> {t("Palette")}
        </button>
      </FontHead>

      {palettes.length === 0 ? (
        <div className="fi-section fs-empty">
          <p className="k-body">{t("No palettes. Add one to draw colour glyphs: then use + Colour in the glyph editor.")}</p>
        </div>
      ) : (
        <div className="fs-body">
          <div className="ff-main">
            {palettes.map((palette, i) => (
              <section key={i} className="fi-section fc-palette" aria-label={paletteName(i)}>
                <h3 className="k-body-strong">{paletteName(i)}</h3>
                <div className="fc-swatches">
                  {palette.map((value, j) => (
                    <button key={j} type="button" className="fc-swatch" aria-pressed={i === p && j === c}
                      aria-label={t("Palette {p}, colour {c}", { p: i + 1, c: j + 1 })} onClick={() => setPicked({ palette: i, colour: j })}>
                      <span style={{ background: value }} />
                      <code dir="ltr">{value.slice(0, 7)}</code>
                    </button>
                  ))}
                </div>
                <div className="fc-sample" dir="ltr" style={colours(on(i))}>
                  {coloured.length === 0
                    ? <span className="k-caption">{t("No colour letters yet. Use + Colour in the glyph editor.")}</span>
                    : coloured.slice(0, 8).map((g) => letter(g, 48, palette))}
                </div>
                <button type="button" className="icon-btn" aria-label={t("More for {name}", { name: paletteName(i) })} title={t("More actions")} aria-haspopup="menu"
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, palette: i }); }}>
                  <MoreIcon size={16} />
                </button>
              </section>
            ))}
            {menu && <ContextMenu x={menu.x} y={menu.y} label={paletteName(menu.palette)} onClose={() => setMenu(null)} items={[
              { label: t("On white"), onSelect: () => setChosen({ ...chosen, [menu.palette]: "light" }) },
              { label: t("On dark"), onSelect: () => setChosen({ ...chosen, [menu.palette]: "dark" }) },
              // The first palette is the one apps show, so it stays.
              { label: t("Remove palette"), separatorBefore: true, onSelect: menu.palette > 0 ? () => { setChosen({}); onSave(palettes.filter((_, k) => k !== menu.palette)); } : undefined },
            ]} />}

            <section className="fi-section" aria-labelledby="fc-letters">
              <h3 id="fc-letters" className="k-subtitle">{t("Letters with colour")}</h3>
              <div className="fc-tiles" dir="ltr">
                {coloured.map((g) => <span key={g.name} className="fc-tile" style={colours(on(0))}>{letter(g, 56, palettes[0])}</span>)}
                <button type="button" className="btn btn-secondary btn-sm" onClick={onAddColour}>{t("Add colour to more letters")}</button>
              </div>
            </section>

            <div className="fm-cards">
              <section className="fi-section" aria-labelledby="fc-contrast">
                <h3 id="fc-contrast" className="k-subtitle">{t("Contrast")}</h3>
                <p className="k-caption muted">{t("Checks each colour against its palette's background.")}</p>
                <ul className="fc-checks">
                  {checks.map(({ value, i, j, hard }) => (
                    <li key={`${i}:${j}`}>
                      <button type="button" className="fc-check" onClick={() => setPicked({ palette: i, colour: j })}>
                        <span>{on(i) === "light" ? t("{colour} on white", { colour: nameOf(value) }) : t("{colour} on dark", { colour: nameOf(value) })}</span>
                        <em className={hard ? undefined : "is-good"}>{hard ? t("Hard to read") : t("Good")}</em>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="fi-section" aria-labelledby="fc-where">
                <h3 id="fc-where" className="k-subtitle">{t("Where colour works")}</h3>
                <dl className="fc-where">
                  <dt>{t("Browsers")}</dt><dd>{t("Colour layers")}</dd>
                  <dt>{t("Office on Windows")}</dt><dd>{t("Solid colours")}</dd>
                  <dt>{t("Everywhere else")}</dt><dd>{t("One-colour version")}</dd>
                </dl>
              </section>
            </div>
            {ownColours && perMaster}
          </div>

          <Docked group="colours" label={nameOf(palettes[p][c])} className="fs-side fp-lined">
            <section className="fs-head">
              <h3 className="k-subtitle">{nameOf(palettes[p][c])}</h3>
              <span className="k-caption muted">{t("colour {n}", { n: c + 1 })}</span>
            </section>
            <section>
              <h4 className="k-body-strong">{t("Colour")}</h4>
              <div className="fc-hex">{cell(palettes[p][c].replace(/^(#.{6})ff$/i, "$1"), t("Colour {n}", { n: c + 1 }), (v) => set(p, c, v))}</div>
              <Fade key={`${p}:${c}`} value={palettes[p][c]} onCommit={(v) => set(p, c, v)} />
            </section>
            <section>
              <h4 className="k-body-strong">{t("Used by")}</h4>
              {used(c).length === 0 ? <p className="k-caption muted">{t("No letters use this colour.")}</p> : (
                <>
                  <div className="fc-used" dir="ltr">{used(c).slice(0, 12).map((g) => letter(g, 36))}</div>
                  <p className="k-caption muted">{t("Changing it updates these letters.")}</p>
                </>
              )}
            </section>
            <section>
              <h4 className="k-body-strong">{t("Per master")}</h4>
              <Switch label={t("Different colour in each master")} checked={ownColours} disabled={info.masters.length < 2}
                hint={info.masters.length < 2 ? t("Needs a second master") : undefined} onChange={togglePerMaster} />
            </section>
            <details className="fd-expert">
              <summary><span className="k-body-strong">{t("Expert")}</span><span className="k-caption muted">{t("COLR and SVG export")}</span></summary>
              <div className="fd-expert-body">
                <Switch label={t("Colour layers in the font (COLR)")} checked={param("Export COLR Table", true)} onChange={(v) => setParam("Export COLR Table", true, v)} />
                <Switch label={t("SVG colour as well")} checked={param("Color Layers to SVG", false)} onChange={(v) => setParam("Color Layers to SVG", false, v)} />
                <button type="button" className="btn btn-secondary btn-sm" disabled={palettes[0].length === 1}
                  onClick={() => onSave(palettes.map((q) => q.filter((_, k) => k !== c)))}>
                  <CloseIcon size={14} /> {t("Remove colour {n}", { n: c + 1 })}
                </button>
              </div>
            </details>
          </Docked>
        </div>
      )}
    </section>
  );
}

/** How solid a colour is (100 is not faded), saved when the slider is let go. */
function Fade({ value, onCommit }: { value: string; onCommit: (v: string) => unknown }) {
  const saved = Math.round(rgba(value)[3] * 100);
  const [percent, setPercent] = useState(saved);
  // A save or an undo moves the slider without rebuilding it, which would drop the keyboard focus.
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) { setSeen(saved); setPercent(saved); }
  const settle = () => { if (percent !== saved) onCommit(value.slice(0, 7) + Math.round(percent * 2.55).toString(16).padStart(2, "0")); };
  return (
    <label className="fs-slider">
      <span>{t("Fade")}</span>
      <span className="k-code">{percent}</span>
      <input type="range" min={0} max={100} value={percent} aria-label={t("Fade")} onChange={(e) => setPercent(Number(e.target.value))} onPointerUp={settle} onKeyUp={settle} onBlur={settle} />
    </label>
  );
}
