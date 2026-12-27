import { componentMatrix, componentParts } from "../../lib/pathGestures";
import { type Guide, type LayerInfo, type LayerView } from "../../lib/backend";
import { moveSelection, ORIGIN_LABELS, type EditPath } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { poleName } from "../../lib/poleName";
import { handleInfo, referencePoint, scaleSelection, selectedBounds, selectionCounts, setHandleLength, setHandleOffset, twoPointDistance } from "../../lib/infoMeasure";
import { MetricField } from "../MetricField";
import { Comp, GuideRef, countLabel, selectionLabel } from "../editor/shared";
import { SmartProperty, GuideNameField, AnchorContextField, AnchorNameField } from "../editor/parts";
import type { EditNode } from "../../lib/outline";

interface Props {
  selGuide: Guide | undefined;
  guideSel: GuideRef | null;
  currentLayer: LayerInfo | undefined;
  master: string;
  onError: (e: unknown) => void;
  updateGuide: (ref: GuideRef, patch: Partial<Guide>) => void;
  switchGuideScope: (ref: GuideRef) => void;
  oneNode: EditNode | undefined;
  one: [number, number] | null;
  paths: EditPath[];
  selection: Set<string>;
  setPaths: React.Dispatch<React.SetStateAction<EditPath[]>>;
  commit: (next: EditPath[], nextComps?: Comp[] | undefined, width?: number | undefined, moved?: boolean) => void;
  oneComp: Comp | undefined;
  onOpenGlyph: ((name: string) => void) | undefined;
  setComponentAlign: (indices: number[], align: boolean) => void;
  compSel: Set<number>;
  moveComp: (i: number, dx: number, dy: number) => void;
  comps: Comp[];
  setComps: React.Dispatch<React.SetStateAction<Comp[]>>;
  setReplacing: React.Dispatch<React.SetStateAction<number | null>>;
  setComponentAnchor: (index: number, anchor: string | null) => void;
  setComponentSmart: (index: number, values: Record<string, number>) => void;
  oneAnchor: { name: string; x: number; y: number; } | undefined;
  renameAnchorTo: (old: string, newName: string) => void;
  layer: LayerView;
  setAnchorContext: (name: string, context: string) => void;
  moveAnchorsBy: (moves: { name: string; dx: number; dy: number; }[]) => void;
  anchorSel: Set<string>;
  tf: { sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean; origin: number; from: number | null; allMasters: boolean; };
  setTf: React.Dispatch<React.SetStateAction<{ sx: number; sy: number; rot: number; kx: number; ky: number; mh: boolean; mv: boolean; origin: number; from: number | null; allMasters: boolean; }>>;
  /** The part’s name, anchor and swap are shown in a section of their own. */
  partPanel?: boolean;
}

export function PositionSection({
  selGuide,
  guideSel,
  currentLayer,
  master,
  onError,
  updateGuide,
  switchGuideScope,
  oneNode,
  one,
  paths,
  selection,
  setPaths,
  commit,
  oneComp,
  onOpenGlyph,
  setComponentAlign,
  compSel,
  moveComp,
  comps,
  setComps,
  setReplacing,
  setComponentAnchor,
  setComponentSmart,
  oneAnchor,
  renameAnchorTo,
  layer,
  setAnchorContext,
  moveAnchorsBy,
  anchorSel,
  tf,
  setTf,
  partPanel,
}: Props) {
  return (
    <section className="inspector-section" aria-label={t("Position and size")}>
      <h3 className="inspector-title">{t("Position and size")}</h3>
      <div className="inspector-fields">
    {selGuide && guideSel ? (
      <>
        <div className="info-title">
          <span className="k-body-strong">{t("Guide")}</span>
          <span className="k-caption muted">{guideSel.scope === "local" ? t("local · layer {name}", { name: currentLayer?.kind === "smart" ? poleName(currentLayer.label) : currentLayer?.label ?? master }) : t("global · every glyph")}</span>
        </div>
        <MetricField onInvalid={onError} label="X" value={selGuide.x} onCommit={(v) => updateGuide(guideSel, { x: v })} />
        <MetricField onInvalid={onError} label="Y" value={selGuide.y} onCommit={(v) => updateGuide(guideSel, { y: v })} />
        <MetricField onInvalid={onError} decimals label={t("Angle")} disabled={selGuide.angleLocked} value={selGuide.angle} onCommit={(v) => updateGuide(guideSel, { angle: v })} />
        <label className="check-row"><input type="checkbox" checked={!!selGuide.angleLocked} onChange={(e) => updateGuide(guideSel, { angleLocked: e.target.checked || undefined })} /><span className="k-caption">{t("Lock angle")}</span></label>
        {guideSel.scope === "local" ? (
          <label className="info-field" title={t("The guide keeps its distance to this side when the sidebearings or width change")}>
            <span className="k-caption muted">{t("Moves with")}</span>
            <select className="select" aria-label={t("Moves with")} value={selGuide.follows ?? ""} onChange={(e) => updateGuide(guideSel, { follows: (e.target.value || undefined) as Guide["follows"] })}>
              <option value="">{t("Nothing")}</option>
              <option value="left">{t("Left sidebearing")}</option>
              <option value="right">{t("Right sidebearing")}</option>
              <option value="both">{t("Both sidebearings")}</option>
            </select>
          </label>
        ) : (
          <label className="info-field" title={t("Glyph names separated by spaces; * stands for any text")}>
            <span className="k-caption muted">{t("Only in glyphs")}</span>
            <input key={`${guideSel.index}:${selGuide.glyphs ?? ""}`} className="metric-input anchor-name-input" aria-label={t("Only in glyphs")} defaultValue={selGuide.glyphs ?? ""} placeholder={t("All glyphs")}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v !== (selGuide.glyphs ?? "")) updateGuide(guideSel, { glyphs: v || undefined }); }} />
          </label>
        )}
        <button type="button" className={`align-toggle${selGuide.locked ? " is-manual" : " is-auto"}`} aria-pressed={selGuide.locked ?? false}
          title={selGuide.locked ? t("Locked: this guide can't be moved. Click to unlock.") : t("Unlocked: this guide can be dragged. Click to lock.")}
          onClick={() => updateGuide(guideSel, { locked: !selGuide.locked })}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="5" y="11" width="14" height="9" rx="2" />
            {selGuide.locked ? <path d="M8 11V7a4 4 0 0 1 8 0v4" /> : <path d="M8 11V7a4 4 0 0 1 7.5-2" />}
          </svg>
        </button>
        <button type="button" className={`btn btn-secondary btn-sm${selGuide.showMeasurement ? " is-on" : ""}`} aria-pressed={selGuide.showMeasurement ?? false}
          title={t("Measurement guide: show the distances where this guide crosses the outline")}
          onClick={() => updateGuide(guideSel, { showMeasurement: !selGuide.showMeasurement })}>{t("Measure")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchGuideScope(guideSel)}
          title={guideSel.scope === "local" ? t("Draw this guide in every glyph of this master") : t("Draw this guide only in this layer")}>
          {guideSel.scope === "local" ? t("Make global") : t("Make local")}
        </button>
        <GuideNameField name={selGuide.name ?? ""} onRename={(n) => updateGuide(guideSel, { name: n || undefined })} />
      </>
    ) : oneNode && one ? (
      <>
        <MetricField onInvalid={onError} label="X" value={oneNode.x} onCommit={(v) => { const next = moveSelection(paths, selection, v - oneNode.x, 0); setPaths(next); commit(next, undefined, undefined, true); }} />
        <MetricField onInvalid={onError} label="Y" value={oneNode.y} onCommit={(v) => { const next = moveSelection(paths, selection, 0, v - oneNode.y); setPaths(next); commit(next, undefined, undefined, true); }} />
        {(() => {
          // A handle: its offset and length from its node (SMO-92).
          const h = paths[one[0]] ? handleInfo(paths[one[0]], one[1]) : null;
          if (!h) return null;
          const put = (next: typeof paths) => { setPaths(next); commit(next); };
          return (
            <>
              <MetricField onInvalid={onError} label="ΔX" title={t("The handle's offset from its node")} value={h.dx} onCommit={(v) => put(setHandleOffset(paths, one[0], one[1], v, h.dy))} />
              <MetricField onInvalid={onError} label="ΔY" title={t("The handle's offset from its node")} value={h.dy} onCommit={(v) => put(setHandleOffset(paths, one[0], one[1], h.dx, v))} />
              <MetricField onInvalid={onError} label={t("Length")} title={t("How long the handle is. A length you type keeps its direction.")} decimals value={h.length} onCommit={(v) => put(setHandleLength(paths, one[0], one[1], v))} />
            </>
          );
        })()}
      </>
    ) : oneComp ? (
      <>
        {partPanel ? null : onOpenGlyph ? (
          <button type="button" className="info-comp info-comp-link k-label" title={t("Open “{name}” (or double-click the component)", { name: oneComp.base })}
            onClick={() => onOpenGlyph(oneComp.base)}>◇ {oneComp.base} ↗</button>
        ) : <span className="info-comp k-label" title={t("Selected component")}>◇ {oneComp.base}</span>}
        <button type="button" className={`align-toggle${oneComp.align ? " is-auto" : " is-manual"}`} aria-pressed={oneComp.align} disabled={oneComp.locked}
          title={oneComp.locked ? t("Locked component: right-click it to unlock") : oneComp.align ? t("Placed by its anchors. Click to place it by hand.") : t("Placed by hand. Click to place it by its anchors.")}
          onClick={() => setComponentAlign([...compSel], !oneComp.align)}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="5" y="11" width="14" height="9" rx="2" />
            {oneComp.align ? <path d="M8 11V7a4 4 0 0 1 8 0v4" /> : <path d="M8 11V7a4 4 0 0 1 7.5-2" />}
          </svg>
        </button>
        <MetricField onInvalid={onError} label="X" disabled={oneComp.locked} value={oneComp.transform[4] + oneComp.dx} onCommit={(v) => moveComp([...compSel][0], v - (oneComp.transform[4] + oneComp.dx), 0)} />
        <MetricField onInvalid={onError} label="Y" disabled={oneComp.locked} value={oneComp.transform[5] + oneComp.dy} onCommit={(v) => moveComp([...compSel][0], 0, v - (oneComp.transform[5] + oneComp.dy))} />
        {(() => {
          const parts = componentParts(oneComp.transform);
          const set = (patch: Partial<typeof parts>) => {
            const i = [...compSel][0];
            const next = comps.map((c, j) => (j === i ? { ...c, transform: componentMatrix({ ...parts, ...patch }, [c.transform[4], c.transform[5]]), align: false } : c));
            setComps(next);
            commit(paths, next);
          };
          return <>
            {!partPanel && <label className="info-field">
              <span className="k-caption muted">{t("Base glyph")}</span>
              <button type="button" className="btn btn-secondary btn-sm" disabled={oneComp.locked} title={t("Change the base glyph")} onClick={() => setReplacing([...compSel][0])}><bdi>{oneComp.base}</bdi></button>
            </label>}
            <MetricField onInvalid={onError} decimals label={t("Scale X %")} disabled={oneComp.locked} value={parts.sx} onCommit={(v) => set({ sx: v })} />
            <MetricField onInvalid={onError} decimals label={t("Scale Y %")} disabled={oneComp.locked} value={parts.sy} onCommit={(v) => set({ sy: v })} />
            <MetricField onInvalid={onError} decimals label={t("Rotate °")} disabled={oneComp.locked} value={parts.rotation} onCommit={(v) => set({ rotation: v })} />
            <MetricField onInvalid={onError} decimals label={t("Skew X °")} disabled={oneComp.locked} value={parts.slant} onCommit={(v) => set({ slant: v })} />
          </>;
        })()}
        {!partPanel && ((oneComp.anchorChoices?.length ?? 0) > 0 || oneComp.anchor) && (
          <label className="info-field" title={t("The anchor this component attaches to: its plain one, or an alternate such as top_viet for stacked Vietnamese marks. Applies in every master.")}>
            <span className="k-caption muted">{t("Anchor")}</span>
            <select className="select component-anchor" aria-label={t("Anchor")} value={oneComp.anchor ?? ""}
              onChange={(e) => setComponentAnchor([...compSel][0], e.target.value === "" ? null : e.target.value)}>
              <option value="">{t("Default")}</option>
              {[...new Set([...(oneComp.anchorChoices ?? []), ...(oneComp.anchor ? [oneComp.anchor] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        {!partPanel && (oneComp.smartAxes ?? []).map((a) => (
          <SmartProperty key={a.name} axis={a} value={oneComp.smart?.[a.name] ?? a.min} onInvalid={onError}
            onCommit={(v) => setComponentSmart([...compSel][0], { ...oneComp.smart, [a.name]: v })} />
        ))}
      </>
    ) : oneAnchor ? (
      <>
        <AnchorNameField name={oneAnchor.name} onRename={(n) => renameAnchorTo(oneAnchor.name, n)} />
        {oneAnchor.name.startsWith("*") && oneAnchor.name.length > 1 && (
          <AnchorContextField name={oneAnchor.name} context={layer.anchorContexts?.[oneAnchor.name] ?? ""} onCommit={(c) => setAnchorContext(oneAnchor.name, c)} />
        )}
        <MetricField onInvalid={onError} label="X" value={oneAnchor.x} onCommit={(v) => moveAnchorsBy([{ name: oneAnchor.name, dx: v - oneAnchor.x, dy: 0 }])} />
        <MetricField onInvalid={onError} label="Y" value={oneAnchor.y} onCommit={(v) => moveAnchorsBy([{ name: oneAnchor.name, dx: 0, dy: v - oneAnchor.y }])} />
      </>
    ) : selection.size >= 2 && compSel.size === 0 && anchorSel.size === 0 && !selGuide ? (() => {
      // Several points (SMO-92): X and Y of a chosen point of their box, and the
      // distance when there are two.
      const b = selectedBounds(paths, selection);
      if (!b) return <span className="k-caption muted info-count">{selectionLabel(selection.size, 0, 0)}</span>;
      const ref = referencePoint(b, tf.origin);
      const move = (dx: number, dy: number) => { const next = moveSelection(paths, selection, dx, dy); setPaths(next); commit(next, undefined, undefined, true); };
      const d = twoPointDistance(paths, selection);
      const fmt = (v: number) => String(Math.round(v * 10) / 10);
      return (
        <>
          <fieldset className="origin-picker info-origin" aria-label={t("X and Y refer to this point of the selection")} title={t("X and Y refer to this point of the selection")}>
            {ORIGIN_LABELS.map((label, i) => (
              <button key={label} type="button" aria-pressed={tf.origin === i} className={`origin-dot${tf.origin === i ? " is-active" : ""}`}
                title={t(label)} aria-label={t(label)} onClick={() => setTf({ ...tf, origin: i })} />
            ))}
          </fieldset>
          <MetricField onInvalid={onError} label="X" decimals value={ref.x} onCommit={(v) => move(v - ref.x, 0)} />
          <MetricField onInvalid={onError} label="Y" decimals value={ref.y} onCommit={(v) => move(0, v - ref.y)} />
          {/* Width and height of the selection (SMO-44): typing a size scales from the reference point. */}
          <MetricField onInvalid={onError} label="W" title={t("Width of the selection. Typing a size scales it from the point picked in the grid.")} decimals value={b.maxX - b.minX} disabled={b.maxX - b.minX < 1e-9}
            onCommit={(v) => { const next = scaleSelection(paths, selection, v / (b.maxX - b.minX), 1, ref); setPaths(next); commit(next); }} />
          <MetricField onInvalid={onError} label="H" title={t("Height of the selection. Typing a size scales it from the point picked in the grid.")} decimals value={b.maxY - b.minY} disabled={b.maxY - b.minY < 1e-9}
            onCommit={(v) => { const next = scaleSelection(paths, selection, 1, v / (b.maxY - b.minY), ref); setPaths(next); commit(next); }} />
          <span className="info-measure">
            <span className="k-caption muted">{countLabel(selectionCounts(paths, selection))}</span>
            {d && <>
              <span className="info-measure-value" title={t("Distance between the two selected points")}>⟷ {fmt(d.distance)}</span>
              <span className="k-caption muted">ΔX {fmt(d.dx)} · ΔY {fmt(d.dy)}</span>
              {!!layer.metrics.italicAngle && <span className="k-caption muted">{t("Across the slant: {v}", { v: fmt(d.dx - Math.tan((layer.metrics.italicAngle * Math.PI) / 180) * d.dy) })}</span>}
            </>}
          </span>
        </>
      );
    })() : null}
      </div>
    </section>
  );
}
