// SMO-537 · The Styles page: every named style with a sample of it,
// its main settings beside the list, and "Suggest a full set".
import { useRef, useState, type ReactNode } from "react";
import type { FontInfo, Instance } from "../../lib/backend";
import { designToUser, userToDesign } from "../../lib/axisMap";
import { t, tn } from "../../lib/i18n";
import { buttonGives, samePlace, setButtonGives, styleValue, suggestStyles } from "../../lib/styleSet";
import { AddIcon, MoreIcon } from "../Icons";
import { ContextMenu } from "../ContextMenu";
import { PreviewLine } from "../PreviewPane";
import { Switch } from "../ui/Switch";
import { Field } from "./fields";
import { Docked, FontHead } from "./FontPage";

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
  /** A setting is being searched for, so nothing stays folded away. */
  searching: boolean;
}

export function StylesPage({ info, list, picked, onPick, onChange, version, onAsMaster, onGenerate, onAxes, expert, searching }: Props) {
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
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const exported = tn(list.filter((i) => i.export !== false).length, "{n} style is exported", "{n} styles are exported");
  const width = (it: Instance) => {
    const value = it.widthClass ?? styleValue(axes, it, "wdth");
    // 5 is the normal width class, 100 the normal place on a width axis.
    return value === null || value === (it.widthClass === undefined ? 100 : 5) ? t("Normal") : value;
  };

  return (
    <section className="fs-page" data-group="exports" aria-labelledby="fi-instances">
      <FontHead id="fi-instances" title={t("Styles")} subtitle={t("The fonts people will choose from")}>
        <button type="button" className="icon-btn" aria-label={t("More actions")} title={t("More actions")} aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); }}>
          <MoreIcon size={16} />
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={suggested.length === 0} onClick={() => add(suggested)}
          title={axes.some((a) => a.tag === "wght") ? suggested.length ? suggested.map((s) => s.name).join(", ") : t("The font has the full set") : t("Add a weight axis first")}>
          {t("Suggest a full set")}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={axes.length === 0} title={axes.length === 0 ? noAxis : undefined}
          onClick={() => {
            let n = list.length + 1;
            while (list.some((i) => i.name === t("Instance {n}", { n }))) n += 1;
            add([{ name: t("Instance {n}", { n }), location: Object.fromEntries(axes.map((a) => [a.tag, userToDesign(a, a.default)])), export: true }]);
          }}>
          <AddIcon size={14} /> {t("Style")}
        </button>
      </FontHead>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("More actions")} onClose={() => setMenu(null)} items={[
        { label: t("Move up"), onSelect: at > 0 ? () => move(at, at - 1) : undefined },
        { label: t("Move down"), onSelect: style && at < list.length - 1 ? () => move(at, at + 1) : undefined },
        { label: t("Remove instance"), onSelect: style ? () => { onPick(Math.max(0, at - 1)); onChange(list.filter((_, j) => j !== at)); } : undefined },
        { label: t("Add for each master"), separatorBefore: true, onSelect: axes.length && forMasters.length ? () => add(forMasters) : undefined },
        { label: t("Generate as New Font"), onSelect: list.length ? onGenerate : undefined },
      ]} />}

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
                  <input type="checkbox" checked={it.export !== false} aria-label={t("Export {name}", { name: it.name })} title={exported}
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
                    <span className="fs-sample" aria-hidden="true"><PreviewLine text="Hnmo" master={master} location={it.location} version={version} size={34} emptyText="" /></span>
                    <strong>{it.name}</strong>
                    <span>{it.weightClass ?? styleValue(axes, it, "wght") ?? "—"}</span>
                    <span>{width(it)}</span>
                    <span><em className={`fs-from${info.masters.some((m) => same(m.location, it.location)) ? " is-drawn" : ""}`}>
                      {info.masters.some((m) => same(m.location, it.location)) ? t("Drawn") : t("Made for you")}
                    </em></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <StyleSide key={`${at}:${list.length}:${moves}`} info={info} list={list} at={at} version={version} onChange={onChange} onAsMaster={onAsMaster} expert={expert(style, at)} searching={searching} />
        </div>
      )}
    </section>
  );
}

/** The picked style: a preview, where it sits, its menu name and what export does. */
function StyleSide({ info, list, at, version, onChange, onAsMaster, expert, searching }: {
  info: FontInfo; list: Instance[]; at: number; version: number; expert: ReactNode; searching: boolean;
  onChange: (list: Instance[]) => unknown; onAsMaster: (style: Instance) => unknown;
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
  const [open, setOpen] = useState(false);
  const gives = (button: "bold" | "italic", label: string) => {
    const { value, fixed } = buttonGives(list, at, button);
    return (
      <label className="fs-gives" title={fixed ? t("This style is the one that button gives.") : t("Apps group the styles a button leads between into one family.")}>
        <span className="k-body">{label}</span>
        <select className="select" value={value} disabled={fixed} aria-label={label} onChange={(e) => onChange(setButtonGives(list, at, button, Number(e.target.value)))}>
          <option value={-1}>{t("None")}</option>
          {list.map((o, j) => j !== at && <option key={j} value={j}>{o.name}</option>)}
        </select>
      </label>
    );
  };
  return (
    <Docked group="exports" label={style.name} className="fs-side fp-lined">
      <section className="fs-head">
        <h3 className="k-subtitle">{style.name}</h3>
        <span className="k-caption muted">{t("style")}</span>
      </section>
      <section>
        <h4 className="k-body-strong">{t("Preview")}</h4>
        <div className="fs-preview"><PreviewLine text="humour" master={info.masters[0]?.id ?? ""} location={location} version={version} size={56} /></div>
      </section>
      <section>
        <h4 className="k-body-strong">{t("Position")}</h4>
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
      </section>
      <section>
        <h4 className="k-body-strong">{t("In menus")}</h4>
        <label className="fp-field"><span className="k-caption muted">{t("Name")}</span>
          <Field label={t("Instance name")} value={style.name} width="100%" mono={false} numeric={false} onCommit={(v) => patch({ name: v })} />
        </label>
        {gives("bold", t("Bold button gives"))}
        {gives("italic", t("Italic button gives"))}
      </section>
      <section>
        <h4 className="k-body-strong">{t("When exporting")}</h4>
        <Switch label={t("Export this style")} checked={style.export !== false} onChange={(v) => patch({ export: v })} />
        <Switch label={t("Automatic hints")} checked={style.autohint !== false} onChange={(v) => patch({ autohint: v ? undefined : false })} />
      </section>
      <section>
        <button type="button" className="btn btn-secondary btn-sm fs-master" disabled={info.axes.length === 0 || drawn}
          title={drawn ? t("A master is already here") : t("Adds a master here, with the outlines the font interpolates at this instance")} onClick={() => onAsMaster(style)}>{t("Turn into a master")}</button>
      </section>
      <details className="fd-expert" open={open || searching} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary><span className="k-body-strong">{t("Expert")}</span><span className="k-caption muted">{t("parameters, STAT, own family name")}</span></summary>
        <div className="fd-expert-body">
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
          {expert}
        </div>
      </details>
    </Docked>
  );
}
