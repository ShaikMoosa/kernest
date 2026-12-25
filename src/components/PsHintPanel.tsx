// SMO-497: the Hints inspector below the hint rows: the picked hint's numbers, adding
// hints from the picked nodes, autohinting, and the settings that steer both.
import { useEffect, useState } from "react";
import { backend, type FontInfo, type Hint, type LayerView, type NodeRef } from "../lib/backend";
import type { EditPath } from "../lib/outline";
import { hintsFromNodes, unlinked } from "../lib/psHints";
import { MetricField } from "./MetricField";
import { t } from "../lib/i18n";

interface Props {
  layer: LayerView;
  paths: EditPath[];
  picked: NodeRef[];
  selected: number[];
  onSelect: (next: number[]) => void;
  onChange: (next: Hint[]) => void;
  /** Where a ghost hint turns from marking a bottom (left) edge to a top (right) one. */
  middle: { horizontal: number; vertical: number };
  disabled: boolean;
  version: number;
  open: boolean;
  onNoAutohint: (value: boolean) => void;
  onAutohint: () => void;
  /** A font-wide setting changed. */
  onFontChanged: (info: FontInfo) => void;
  onError: (e: unknown) => void;
}

export function PsHintPanel({ layer, paths, picked, selected, onSelect, onChange, middle, disabled, version, open, onNoAutohint, onAutohint, onFontChanged, onError }: Props) {
  const [info, setInfo] = useState<FontInfo | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    backend.fontInfo().then(
      (i) => { if (live) setInfo(i); },
      () => { if (live) setInfo(null); },
    );
    return () => { live = false; };
  }, [open, version]);

  const hints = layer.hints;
  const index = selected[selected.length - 1];
  const hint = index === undefined ? undefined : hints[index];

  /** Adds hints from the picked nodes, or a plain one when they make none. */
  const add = (horizontal: boolean) => {
    const made = hintsFromNodes(paths, picked, horizontal, horizontal ? middle.horizontal : middle.vertical);
    const next = [...hints, ...(made.length ? made : [{ horizontal, position: 0, width: 80 }])];
    onChange(next);
    onSelect([next.length - 1]);
  };
  const patch = (p: Partial<Hint>) => onChange(hints.map((h, i) => (i === index ? unlinked({ ...h, ...p }) : h)));
  const font = (change: Promise<FontInfo>) => change.then((i) => { setInfo(i); onFontChanged(i); }, onError);

  const source = info?.customParameters.find((p) => p.name === "Get Hints From Master" && !p.disabled)?.value ?? "";

  return (
    <>
      {hint && (
        <div className="pshint-selected" role="group" aria-label={t("Hint selected")}>
          <span className="k-caption muted">{t("Hint selected")}</span>
          <div className="hint-row">
            <MetricField onInvalid={onError} label={t("Origin")} value={hint.position} disabled={disabled} onCommit={(v) => patch({ position: v })} />
            <MetricField onInvalid={onError} label={t("Size")} value={hint.width} disabled={disabled} onCommit={(v) => patch({ width: v })} />
          </div>
          <div className="hints-add">
            <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || hint.width === 0}
              onClick={() => onChange(hints.map((h, i) => (i === index ? { horizontal: h.horizontal, position: h.position, width: 0, ghostTop: true, origin: h.target } : h)))}>{t("Make ghost hint")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
              onClick={() => { onChange(hints.filter((_, i) => i !== index)); onSelect([]); }}>{t("Delete")}</button>
          </div>
        </div>
      )}
      <p className="k-caption muted hints-note">{t("Drag ● for origin and ▲ for size onto nodes to link them.")}</p>
      <div className="hints-add">
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("From the selected nodes")} onClick={() => add(true)}>{t("Add horizontal")}</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("From the selected nodes")} onClick={() => add(false)}>{t("Add vertical")}</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} title={t("A ghost hint marks a single edge, with no width")}
          onClick={() => onChange([...hints, { horizontal: true, position: 0, width: 0, ghostTop: true }])}>{t("+ Ghost")}</button>
      </div>
      <button type="button" className="btn btn-primary btn-sm" disabled={disabled}
        title={t("Replace this glyph’s hints with the automatic ones, ready to edit")}
        onClick={() => { onSelect([]); onAutohint(); }}>{t("Autohint glyph")}</button>
      {info && info.masters.length > 1 && (
        <label className="info-field"><span className="k-caption muted">{t("Hints come from weight")}</span>
          <select className="select" value={source} aria-label={t("Hints come from weight")}
            onChange={(e) => font(backend.setCustomParameters([...info.customParameters.filter((p) => p.name !== "Get Hints From Master"), ...(e.target.value ? [{ name: "Get Hints From Master", value: e.target.value }] : [])]))}>
            <option value="">{t("Each style’s master")}</option>
            {info.masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <label className="switch-row">
        <span>{t("Never autohint this glyph")}</span>
        <input type="checkbox" role="switch" className="switch" checked={!!layer.noAutohint} aria-checked={!!layer.noAutohint} disabled={disabled} onChange={(e) => onNoAutohint(e.target.checked)} />
      </label>
      {info && (
        <label className="switch-row" title={t("Flex hints for shallow curve pairs in OTF exports, in the whole font")}>
          <span>{t("Flex hints")}</span>
          <input type="checkbox" role="switch" className="switch" checked={!!info.psHinting.flex} aria-checked={!!info.psHinting.flex} onChange={(e) => font(backend.setPsHinting({ ...info.psHinting, flex: e.target.checked }))} />
        </label>
      )}
    </>
  );
}
