// Masters › Edit's left panel: the masters and the styles between them, each with
// an eye, the font's letters, and the special layers this one can be given.
import { useEffect, useState, type ReactNode } from "react";
import { backend, type FontInfo, type Instance, type Location } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { EyeIcon } from "../Icons";
import { TextGlyphList } from "../TextGlyphList";
import { dropMouseFocus } from "./shared";

/** Kept while the app runs, so a hidden column stays hidden from letter to letter. */
let kept: ReadonlySet<string> = new Set();

export function useHiddenMasters() {
  const [hidden, setHidden] = useState(kept);
  const show = (id: string, on: boolean) => {
    const next = new Set(kept);
    if (on) next.delete(id);
    else next.add(id);
    kept = next;
    setHidden(next);
  };
  return [hidden, show] as const;
}

export function MastersList({ switcher, version, masterId, hidden, glyph, onPick, onShow, onStyle, onAddMaster, onAddStyle, onOpenGlyph, special, children }: {
  /** Edit, Map and Compare, with "+" beside them. */
  switcher: ReactNode;
  version: number;
  /** The master being edited: its column can't be hidden. */
  masterId: string;
  hidden: ReadonlySet<string>;
  glyph: string;
  onPick: (id: string) => void;
  onShow: (id: string, on: boolean) => void;
  /** A style's eye: its place, in design coordinates. */
  onStyle: (location: Location) => void;
  onAddMaster: () => void;
  onAddStyle: () => void;
  onOpenGlyph?: (name: string) => void;
  /** The special layers' buttons. */
  special: ReactNode;
  /** What "More" holds, and the help link under it. */
  children: ReactNode;
}) {
  const [info, setInfo] = useState<{ masters: FontInfo["masters"]; styles: Instance[]; axis?: string } | null>(null);
  useEffect(() => {
    let live = true;
    backend.fontInfo().then((i) => {
      if (!live) return;
      const at = (x: Location, y: Location) => i.axes.every((a) => Math.abs((x[a.tag] ?? 0) - (y[a.tag] ?? 0)) < 0.5);
      setInfo({ masters: i.masters, styles: i.instances.filter((s) => !i.masters.some((m) => at(m.location, s.location))), axis: i.axes[0]?.tag });
    }, () => {});
    return () => { live = false; };
  }, [version]);

  const head = (title: string, add?: string, onAdd?: () => void) => (
    <div className="masters-list-head">
      <h3 className="k-body-strong">{title}</h3>
      {add && <button type="button" className="icon-btn" aria-label={add} title={add} onClick={onAdd}>+</button>}
    </div>
  );
  const row = (key: string, name: string, at: number | undefined, eye: ReactNode, onClick: () => void, current = false) => (
    <li key={key} className={`masters-list-row${current ? " is-current" : ""}`}>
      <button type="button" className="masters-list-name" aria-current={current || undefined} onClick={(e) => { dropMouseFocus(e); onClick(); }}>
        <bdi>{name}</bdi><span className="k-caption muted">{at === undefined ? "" : Math.round(at)}</span>
      </button>
      {eye}
    </li>
  );
  const eye = (name: string, on: boolean, off: boolean, onClick: () => void) => (
    <button type="button" className="icon-btn" aria-label={t("Show {name}", { name })} title={t("Show {name}", { name })} aria-pressed={on} disabled={off}
      onClick={(e) => { dropMouseFocus(e); onClick(); }}><EyeIcon size={14} /></button>
  );

  return (
    <div className="masters-list">
      <section>
        <div className="masters-list-head">
          {switcher}
          <button type="button" className="icon-btn" aria-label={t("Add master")} title={t("Add master")} onClick={onAddMaster}>+</button>
        </div>
        <ul aria-label={t("Masters")}>
          {info?.masters.map((m) => row(m.id, m.name, info.axis ? m.location[info.axis] : undefined,
            eye(m.name, !hidden.has(m.id) || m.id === masterId, m.id === masterId, () => onShow(m.id, hidden.has(m.id))),
            () => { onShow(m.id, true); onPick(m.id); }, m.id === masterId))}
        </ul>
      </section>
      <section>
        {head(t("Styles"), t("Add style"), onAddStyle)}
        <ul aria-label={t("Styles")}>
          {info?.styles.map((s, i) => row(`${i}`, s.name, info.axis ? s.location[info.axis] : undefined,
            eye(s.name, false, false, () => onStyle(s.location)), () => onStyle(s.location)))}
        </ul>
      </section>
      <section className="masters-list-glyphs">
        {head(t("Glyphs"))}
        {onOpenGlyph && <TextGlyphList plain masterId={masterId} version={version} current={glyph} title={(name) => t("Open {glyph}", { glyph: name })} onPick={(g) => onOpenGlyph(g.name)} />}
      </section>
      <section>
        {head(t("Special layers"))}
        <div className="masters-list-special">{special}</div>
      </section>
      <div className="masters-list-more">{children}</div>
    </div>
  );
}
