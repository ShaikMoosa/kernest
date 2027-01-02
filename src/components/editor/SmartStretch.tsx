import { useCallback, useEffect, useRef, useState } from "react";
import { PanelSection } from "../ui/PanelSection";
import { ContextMenu } from "../ContextMenu";
import { backend, type SmartAxis, type SmartStretchView } from "../../lib/backend";
import { focusOnMount } from "../../lib/focusOnMount";
import { t, tn } from "../../lib/i18n";
import { partName } from "../../lib/partName";

/** How many values "Test it" steps through. */
const STEPS = 16;

/**
 * A stretching part's shapes at each end of the chosen property and at the values
 * being tried (SMO-538).
 */
export function useSmartStretch(active: boolean, glyph: string, masterId: string, version: number, onError: (e: unknown) => void) {
  const [view, setView] = useState<SmartStretchView | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [tries, setTries] = useState<Record<string, number>>({});
  const [step, setStep] = useState<number | null>(null);
  const axes = view?.axes ?? [];
  const property = axes.find((a) => a.name === picked) ?? axes[0];
  const tried = (a: SmartAxis) => {
    if (step !== null && a.name === property?.name) return a.min + ((a.max - a.min) * step) / STEPS;
    return Math.min(a.max, Math.max(a.min, tries[a.name] ?? (a.min + a.max) / 2));
  };
  const low = Object.fromEntries(axes.map((a) => [a.name, a.min]));
  const wanted = JSON.stringify([
    low,
    property ? { ...low, [property.name]: property.max } : low,
    Object.fromEntries(axes.map((a) => [a.name, tried(a)])),
  ]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    backend.smartView(glyph, masterId, JSON.parse(wanted) as Record<string, number>[]).then((v) => { if (live) setView(v); }, onError);
    return () => { live = false; };
  }, [active, glyph, masterId, version, wanted, onError]);
  useEffect(() => {
    if (step === null) return;
    const timer = setTimeout(() => setStep(step < STEPS ? step + 1 : null), 90);
    return () => clearTimeout(timer);
  }, [step]);
  const test = useCallback(() => setStep(0), []);
  return {
    view,
    property,
    pick: setPicked,
    tried,
    setTry: (name: string, value: number) => setTries((now) => ({ ...now, [name]: value })),
    test,
    testing: step !== null,
  };
}

export type Stretch = ReturnType<typeof useSmartStretch>;

/** What the two ends of a property are called. */
function endNames(a: SmartAxis): [string, string] {
  if (a.name === t("Height")) return [t("Short"), t("Tall")];
  if (a.name === t("Width")) return [t("Narrow"), t("Wide")];
  if (a.min === 0 && a.max === 1) return [t("Off"), t("On")];
  return [t("Smallest {axis}", { axis: a.name }), t("Largest {axis}", { axis: a.name })];
}

const rounded = (v: number) => Math.round(v * 100) / 100;

/** What to draw, for the property being shown. */
function drawBoth(a: SmartAxis | undefined): string {
  // A property's name is font data: it may be in English or in the app's language.
  const named = (...names: string[]) => !!a && names.includes(a.name);
  if (named("Height", t("Height"))) return t("Draw the part short and tall. Kernest fills in everything between.");
  if (named("Width", t("Width"))) return t("Draw the part narrow and wide. Kernest fills in everything between.");
  return t("Draw the part at both ends. Kernest fills in everything between.");
}

interface ViewProps {
  glyph: string;
  stretch: Stretch;
  locked: boolean;
  /** The key of the master layer, which holds every property's smallest shape. */
  masterKey: string;
  onDraw: (values: Record<string, number>) => void;
  onEdit: (key: string) => void;
  onAddProperty: () => void;
  onDone: () => void;
}

/** Fills the canvas: the part drawn at both ends, and what Kernest makes between. */
export function SmartStretchCards({ glyph, stretch, locked, masterKey, onDraw, onEdit, onAddProperty, onDone }: ViewProps) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  // Keys pressed here must not reach the drawing underneath; Ctrl shortcuts still do.
  useEffect(() => {
    const el = root.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      e.stopPropagation();
      if (e.key === "Escape") onDone();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [onDone]);
  const { view, property } = stretch;
  const bounds = view?.bounds;
  const picture = (index: number) => {
    const shape = view?.shapes[index];
    if (!shape || !bounds) return <svg className="stretch-picture" aria-hidden="true" />;
    const [minX, minY, maxX, maxY] = bounds;
    const size = Math.max(maxX - minX, maxY - minY, 1);
    const pad = size * 0.1, dot = size * 0.022;
    return (
      <svg className="stretch-picture" aria-hidden="true" viewBox={`${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}>
        <g transform="scale(1,-1)">
          <path d={shape.svg} />
          {shape.anchors.map(([x, y], i) => <rect key={i} className="stretch-anchor" x={x - dot} y={y - dot} width={dot * 2} height={dot * 2} transform={`rotate(45 ${x} ${y})`} />)}
        </g>
      </svg>
    );
  };
  let cards = null;
  if (view && property) {
    const [lowName, highName] = endNames(property);
    const end = view.poles.find((p) => view.axes.every((a) => (p.values[a.name] ?? a.min) === (a.name === property.name ? a.max : a.min)));
    cards = (
      <div className="stretch-cards">
        <section className="stretch-card" aria-label={lowName}>
          <header><h3 className="k-subtitle">{lowName}</h3><span className="stretch-badge is-drawn">{t("Drawn")}</span></header>
          <button type="button" className="stretch-face" title={t("Draw this end")} onClick={() => onEdit(masterKey)}>{picture(0)}</button>
          <p className="k-caption muted">{property.name} {rounded(property.min)}</p>
        </section>
        <section className="stretch-card" aria-label={highName}>
          <header>
            <h3 className="k-subtitle">{highName}</h3>
            {!end ? <span className="stretch-badge">{t("Not drawn")}</span>
              : end.matches ? <span className="stretch-badge is-drawn">{t("Drawn")}</span>
              : <span className="stretch-badge is-wrong">{t("Points differ")}</span>}
          </header>
          {end
            ? <button type="button" className="stretch-face" title={t("Draw this end")} onClick={() => onEdit(end.key)}>{picture(1)}</button>
            : <div className="stretch-face"><button type="button" className="btn btn-primary btn-sm" disabled={locked} onClick={() => onDraw({ [property.name]: property.max })}>{t("Draw it")}</button></div>}
          <p className="k-caption muted">{property.name} {rounded(property.max)}</p>
        </section>
        <section className="stretch-card" aria-label={t("In between")}>
          <header><h3 className="k-subtitle">{t("In between")}</h3><span className="stretch-badge is-made">{t("Made for you")}</span></header>
          <div className="stretch-face">{picture(2)}</div>
          <p className="k-caption muted">{property.name} {rounded(stretch.tried(property))}</p>
        </section>
      </div>
    );
  }
  return (
    <section ref={root} className="stretch-view" tabIndex={-1} aria-label={t("Make “{glyph}” stretch", { glyph: partName(glyph) })}>
      <header className="stretch-head">
        <div>
          <h2 className="k-title">{t("Make “{glyph}” stretch", { glyph: partName(glyph) })}</h2>
          <p className="k-caption muted">{drawBoth(property)}</p>
        </div>
        <button type="button" className="btn btn-secondary" disabled={!property || stretch.testing} onClick={stretch.test}>{t("Test it")}</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>{t("Done")}</button>
      </header>
      {cards}
      {view && !property && (
        <div className="stretch-empty">
          <p className="k-body">{t("Add a property, such as height, to say how this part can stretch.")}</p>
          <button type="button" className="btn btn-primary" disabled={locked} onClick={onAddProperty}>{t("+ Property")}</button>
        </div>
      )}
    </section>
  );
}

interface PanelProps {
  glyph: string;
  stretch: Stretch;
  locked: boolean;
  onAxes: (axes: SmartAxis[], renames?: Record<string, string>) => void;
  onAddProperty: () => void;
  onOpenGlyph?: (name: string) => void;
  onExpert: () => void;
}

/** The right panel while a part's stretching is set up. */
export function SmartStretchPanel({ glyph, stretch, locked, onAxes, onAddProperty, onOpenGlyph, onExpert }: PanelProps) {
  const [menu, setMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  const [renaming, setRenaming] = useState<{ was: string; name: string } | null>(null);
  const view = stretch.view;
  const axes = view?.axes ?? [];
  const change = (name: string, patch: Partial<SmartAxis>) => onAxes(axes.map((a) => (a.name === name ? { ...a, ...patch } : a)));
  const rename = () => {
    const next = renaming?.name.trim();
    if (renaming && next && next !== renaming.was) {
      onAxes(axes.map((a) => (a.name === renaming.was ? { ...a, name: next } : a)), { [renaming.was]: next });
      stretch.pick(next);
    }
    setRenaming(null);
  };
  const bound = (a: SmartAxis, which: "min" | "max", label: string) => (
    <label className="info-field">
      <span className="k-caption muted">{label}</span>
      <input key={a[which]} className="metric-input" inputMode="decimal" disabled={locked} defaultValue={a[which]} aria-label={which === "min" ? t("{name} minimum", { name: a.name }) : t("{name} maximum", { name: a.name })}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v !== a[which]) change(a.name, { [which]: v });
          else e.target.value = String(a[which]);
        }} />
    </label>
  );
  return (
    <>
      <header className="inspector-head is-one-line">
        <h2 className="k-title"><bdi>{partName(glyph)}</bdi></h2>
        <span className="k-caption muted">{t("stretching part")}</span>
      </header>
      {axes.map((a) => (
        <section key={a.name} className="stretch-property" aria-label={a.name}>
          <div className="stretch-property-head">
            {renaming?.was === a.name ? (
              <input className="text-input" ref={focusOnMount} value={renaming.name} aria-label={t("Property name")}
                onChange={(e) => setRenaming({ was: a.name, name: e.target.value })} onBlur={rename}
                onKeyDown={(e) => { if (e.key === "Enter") rename(); if (e.key === "Escape") setRenaming(null); }} />
            ) : (
              <button type="button" className="stretch-property-name k-body-strong" aria-pressed={stretch.property?.name === a.name} title={t("Show this property in the cards")} onClick={() => stretch.pick(a.name)}><bdi>{a.name}</bdi></button>
            )}
            <button type="button" className="icon-btn" disabled={locked} aria-label={t("More actions")} aria-haspopup="menu"
              onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, name: a.name }); }}>⋯</button>
          </div>
          <label className="stretch-try">
            <span className="k-caption muted">{t("Try it")}</span>
            <bdi className="k-caption">{rounded(stretch.tried(a))}</bdi>
            <input type="range" min={a.min} max={a.max} step={(a.max - a.min) / 100} value={stretch.tried(a)} onChange={(e) => stretch.setTry(a.name, Number(e.target.value))} />
          </label>
          <div className="stretch-bounds">{bound(a, "min", t("From"))}{bound(a, "max", t("To"))}</div>
        </section>
      ))}
      <div className="stretch-add">
        <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onAddProperty}>{t("+ Property")}</button>
      </div>
      {!!view?.usedIn.length && (
        <section className="inspector-section" aria-label={t("Used in")}>
          <h3 className="inspector-title">{t("Used in")}</h3>
          <ul className="stretch-uses">
            {view.usedIn.map((u) => (
              <li key={u.name}>
                <button type="button" className="stretch-use" title={t("Open {glyph}", { glyph: u.name })} disabled={!onOpenGlyph} onClick={() => onOpenGlyph?.(u.name)}><bdi>{u.character ?? u.name}</bdi></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <PanelSection title={t("Expert")} summary={t("one layer per end")} defaultOpen={false}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onExpert}>{t("All smart settings…")}</button>
      </PanelSection>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} items={[
        { label: t("Rename"), onSelect: () => setRenaming({ was: menu.name, name: menu.name }) },
        { label: t("Remove {name}", { name: menu.name }), danger: true, onSelect: () => onAxes(axes.filter((a) => a.name !== menu.name)) },
      ]} />}
    </>
  );
}

/** The left panel's Parts tab while a part's stretching is set up. */
export function SmartStretchSummary({ glyph, stretch, shapes, onShape }: { glyph: string; stretch: Stretch;
  /** The names of the part's shapes, and drawing one. */
  shapes: string[]; onShape: (index: number) => void }) {
  const view = stretch.view;
  const name = partName(glyph);
  return (
    <div className="parts-panel-list">
      <h3 className="k-body-strong"><bdi>{name.charAt(0).toLocaleUpperCase() + name.slice(1)}</bdi></h3>
      <p className="k-caption muted">{tn(view?.usedIn.length ?? 0, "Part used in {n} letter", "Part used in {n} letters")}</p>
      <ul className="stretch-summary">
        {shapes.map((shape, i) => (
          <li key={i}>
            <button type="button" className="list-item" aria-label={shape} onClick={() => onShape(i)}>
              <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M7 6h14l-4 12H3z" /></svg> <bdi>{shape}</bdi></span>
            </button>
          </li>
        ))}
        {view?.axes.map((a) => (
          <li key={a.name}>
            <button type="button" className="list-item" aria-pressed={stretch.property?.name === a.name} onClick={() => stretch.pick(a.name)}>
              <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 19L19 5M10 5h9v9M14 19H5v-9" /></svg> <bdi>{a.name}</bdi></span>
              <bdi className="k-caption muted" dir="ltr">{rounded(a.min)}–{rounded(a.max)}</bdi>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
