// SMO-537 · The new layout's Styles page: every named style with a sample of it,
// its main settings beside the list, and "Suggest a full set".
import { useRef, useState, type ReactNode } from "react";
import type { FontInfo, Instance } from "../../lib/backend";
import { designToUser, userToDesign } from "../../lib/axisMap";
import { t, tn } from "../../lib/i18n";
import { samePlace, styleValue, suggestStyles } from "../../lib/styleSet";
import { AddIcon, CloseIcon } from "../Icons";
import { PreviewLine } from "../PreviewPane";
import { Switch } from "../ui/Switch";
import { Field } from "./fields";

interface Props {
  info: FontInfo;
  list: Instance[];
  picked: number;
  onPick: (i: number) => void;
  /** Saves the whole list of styles. */
  onChange: (list: Instance[]) => unknown;
  version: number;
  onAsMaster: (style: Instance) => unknown;
  onGenerate: () => void;
  onAxes: () => void;
  /** The less common settings of one style. */
  expert: (style: Instance, i: number) => ReactNode;
}

export function StylesPage({ info, list, picked, onPick, onChange, version, onAsMaster, onGenerate, onAxes, expert }: Props) {
  const dragged = useRef<number | null>(null);
  const at = Math.min(picked, list.length - 1);
  // Goes up when styles change places, so the side panel starts afresh. A rename keeps it.
  const [moves, setMoves] = useState(0);
  const style = list[at];
  const axes = info.axes;
  const master = info.masters[0]?.id ?? "";
  const suggested = suggestStyles(axes, list);
  const add = (added: Instance[]) => { if (added.length) { onPick(list.length); onChange([...list, ...added]); } };
  const move = (from: number, to: number) => {
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onPick(to);
    setMoves((n) => n + 1);
    onChange(next);
  };
  const same = (a: Instance["location"], b: Instance["location"]) => samePlace(axes, a, b);
  const forMasters = info.masters.filter((m) => !list.some((i) => same(i.location, m.location))).map((m) => ({ name: m.name, location: { ...m.location }, export: true }));
  const noAxis = t("Add an axis first");

  return (
    <section className="fs-page" data-group="exports" aria-labelledby="fi-instances">
      <div className="fi-head">
        <div>
          <h2 id="fi-instances" className="k-subtitle">{t("Styles")}</h2>
          <p className="k-caption muted">{t("The fonts people will choose from (instances)")}</p>
        </div>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary btn-sm" disabled={suggested.length === 0} onClick={() => add(suggested)}
          title={axes.some((a) => a.tag === "wght") ? suggested.length ? suggested.map((s) => s.name).join(", ") : t("The font has the full set") : t("Add a weight axis first")}>
          {t("Suggest a full set")}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={axes.length === 0 || forMasters.length === 0}
          title={axes.length === 0 ? noAxis : t("One instance at each master that doesn't have one yet")} onClick={() => add(forMasters)}>
          {t("Add for each master")}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={list.length === 0} title={t("Interpolate one master per instance and open them as a new unsaved font.")} onClick={onGenerate}>
          {t("Generate as New Font")}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={axes.length === 0} title={axes.length === 0 ? noAxis : undefined}
          onClick={() => {
            let n = list.length + 1;
            while (list.some((i) => i.name === t("Instance {n}", { n }))) n += 1;
            add([{ name: t("Instance {n}", { n }), location: Object.fromEntries(axes.map((a) => [a.tag, userToDesign(a, a.default)])), export: true }]);
          }}>
          <AddIcon size={14} /> {t("Style")}
        </button>
      </div>

      {!style ? (
        <div className="fi-section fs-empty">
          <p className="k-body">{axes.length === 0 ? t("Styles sit between your weights. Draw a second weight and give the font an axis first.") : t("No instances. Instances are the named styles (e.g. SemiBold) that get exported.")}</p>
          {axes.length === 0 && <button type="button" className="btn btn-secondary" onClick={onAxes}>{t("Open Axes")}</button>}
        </div>
      ) : (
        <div className="fs-body">
          <div className="fi-section fs-table">
            <div className="fs-columns k-caption muted" aria-hidden="true">
              <span /><span>{t("Looks like")}</span><span>{t("Name")}</span><span>{t("Weight")}</span><span>{t("Width")}</span><span>{t("Where from")}</span>
            </div>
            <ul aria-label={t("Styles (instances)")}>
              {list.map((it, i) => (
                <li key={i} className={`fs-row${i === at ? " is-selected" : ""}`}>
                  <input type="checkbox" checked={it.export !== false} aria-label={t("Export {name}", { name: it.name })}
                    onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, export: e.target.checked } : x)))} />
                  <button type="button" draggable className="fs-pick" aria-pressed={i === at} onClick={() => onPick(i)}
                    onDragStart={(e) => { dragged.current = i; e.dataTransfer.setData("text/plain", String(i)); }}
                    onDragOver={(e) => { if (dragged.current !== null) e.preventDefault(); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = dragged.current;
                      dragged.current = null;
                      if (from !== null && from !== i) move(from, i);
                    }}>
                    <span className="fs-sample" aria-hidden="true"><PreviewLine text="Hnon" master={master} location={it.location} version={version} size={34} emptyText="" /></span>
                    <strong>{it.name}</strong>
                    <span>{it.weightClass ?? styleValue(axes, it, "wght") ?? "—"}</span>
                    <span>{it.widthClass ?? styleValue(axes, it, "wdth") ?? "—"}</span>
                    <span><em className={`fs-from${info.masters.some((m) => same(m.location, it.location)) ? " is-drawn" : ""}`}>
                      {info.masters.some((m) => same(m.location, it.location)) ? t("Drawn") : t("Made for you")}
                    </em></span>
                  </button>
                </li>
              ))}
            </ul>
            {list.length > 1 && (
              <div className="fi-row fs-order">
                <span className="k-caption muted">{tn(list.filter((i) => i.export !== false).length, "{n} style is exported", "{n} styles are exported")}</span>
                <span className="spacer" />
                <button type="button" className="btn btn-secondary btn-sm" disabled={at === 0} onClick={() => move(at, at - 1)}>{t("Move up")}</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={at === list.length - 1} onClick={() => move(at, at + 1)}>{t("Move down")}</button>
              </div>
            )}
          </div>
          <StyleSide key={`${at}:${list.length}:${moves}`} info={info} list={list} at={at} version={version} onChange={onChange} onAsMaster={onAsMaster} onPick={onPick} expert={expert(style, at)} />
        </div>
      )}
    </section>
  );
}

/** The picked style: a preview, where it sits, its menu name and what export does. */
function StyleSide({ info, list, at, version, onChange, onAsMaster, onPick, expert }: {
  info: FontInfo; list: Instance[]; at: number; version: number; expert: ReactNode;
  onChange: (list: Instance[]) => unknown; onAsMaster: (style: Instance) => unknown; onPick: (i: number) => void;
}) {
  const style = list[at];
  const patch = (p: Partial<Instance>) => onChange(list.map((x, j) => (j === at ? { ...x, ...p } : x)));
  const link = style.styleLink;
  const kind = link ? (link.bold && link.italic ? "boldItalic" : link.bold ? "bold" : "italic") : "";
  // The sliders' places while they move; saved when let go.
  const [moving, setMoving] = useState<Instance["location"] | null>(null);
  const location = moving ?? style.location;
  // A second master in one place would break interpolation.
  const drawn = info.masters.some((m) => samePlace(info.axes, m.location, style.location));
  const settle = () => { if (moving) { patch({ location: moving }); setMoving(null); } };
  return (
    <aside className="fi-section fs-side" aria-label={style.name}>
      <h3 className="k-subtitle">{style.name}</h3>
      <div className="fs-preview"><PreviewLine text="Hnoon" master={info.masters[0]?.id ?? ""} location={location} version={version} size={56} /></div>

      <h4 className="k-label">{t("Position")}</h4>
      {info.axes.map((a) => {
        const value = location[a.tag] === undefined ? a.default : Math.round(designToUser(a, location[a.tag]));
        return (
          <label key={a.tag} className="fs-slider">
            <span>{a.name}</span>
            <span className="k-code">{value}</span>
            <input type="range" min={a.min} max={a.max} step={a.max - a.min > 10 ? 1 : 0.01} value={value} aria-label={a.name}
              onChange={(e) => setMoving({ ...location, [a.tag]: userToDesign(a, Number(e.target.value)) })}
              onPointerUp={settle} onKeyUp={settle} onBlur={settle} />
          </label>
        );
      })}

      <h4 className="k-label">{t("In menus")}</h4>
      <label className="info-field"><span className="k-caption muted">{t("Name")}</span>
        <Field label={t("Instance name")} value={style.name} width={240} mono={false} numeric={false} onCommit={(v) => patch({ name: v })} />
      </label>
      <label className="info-field" title={t("Links this instance as the bold or italic of another, so apps group them into one family.")}><span className="k-caption muted">{t("Style link")}</span>
        <select className="select" value={kind} aria-label={t("Style link")}
          onChange={(e) => {
            const k = e.target.value;
            patch({ styleLink: k === "" ? undefined : { bold: k === "bold" || k === "boldItalic", italic: k === "italic" || k === "boldItalic", base: link?.base ?? "" } });
          }}>
          <option value="">{t("None")}</option>
          <option value="bold">{t("Bold")}</option>
          <option value="italic">{t("Italic")}</option>
          <option value="boldItalic">{t("Bold Italic")}</option>
        </select>
      </label>
      {link && (
        <label className="info-field"><span className="k-caption muted">{t("Style of")}</span>
          <select className="select" value={link.base ?? ""} aria-label={t("Style of")} onChange={(e) => patch({ styleLink: { bold: link.bold, italic: link.italic, base: e.target.value } })}>
            <option value="">{t("This family")}</option>
            {list.filter((_, j) => j !== at).map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
          </select>
        </label>
      )}

      <h4 className="k-label">{t("When exporting")}</h4>
      <Switch label={t("Export this style")} checked={style.export !== false} onChange={(v) => patch({ export: v })} />
      <Switch label={t("Automatic hints")} checked={style.autohint !== false} onChange={(v) => patch({ autohint: v ? undefined : false })} />

      <div className="fi-row">
        <button type="button" className="btn btn-secondary btn-sm" disabled={info.axes.length === 0 || drawn}
          title={drawn ? t("A master is already here") : t("Adds a master here, with the outlines the font interpolates at this instance")} onClick={() => onAsMaster(style)}>{t("Instance as master")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { onPick(Math.max(0, at - 1)); onChange(list.filter((_, j) => j !== at)); }}>
          <CloseIcon size={14} /> {t("Remove instance")}
        </button>
      </div>

      <details className="fi-names">
        <summary className="k-caption">{t("Expert")}</summary>
        {expert}
      </details>
    </aside>
  );
}
