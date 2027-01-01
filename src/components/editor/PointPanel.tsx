import { useEffect, useState, type ReactNode } from "react";
import { Segmented } from "../ui/Segmented";
import { MetricField } from "../MetricField";
import { backend } from "../../lib/backend";
import { isOn, nodeKey, parseKey, type EditPath } from "../../lib/outline";
import { toggleSmooth } from "../../lib/editTools";
import { openAt } from "../../lib/pathGestures";
import { handleInfo, setHandleLength } from "../../lib/infoMeasure";
import { compareThickness, straighten, thicknessAt, thicknesses, type Thickness } from "../../lib/pointTools";
import { currentTension } from "../../lib/fitTension";
import { t } from "../../lib/i18n";
import type { EditCommand } from "./shared";

interface Props {
  paths: EditPath[];
  selection: ReadonlySet<string>;
  locked: boolean;
  glyph: string;
  masterId: string;
  /** The letters this one is compared with, when the font has them drawn. */
  glyphNames: ReadonlySet<string>;
  /** The X and Y fields. */
  position: ReactNode;
  /** The Tightness slider's range, and what it does. */
  onTension: (selection: Set<string>, percent: number) => void;
  /** The corner rounding and corner part controls. */
  corners: ReactNode;
  runCommand: (name: EditCommand) => void;
  onPaths: (next: EditPath[], deselect?: boolean) => void;
  onError: (e: unknown) => void;
}

/** Letters that share stems and arches with each other. */
const PEERS = [["n", "h", "m", "u", "o"], ["H", "I", "E", "O", "N"]];

function kindOf(smooth: boolean[]): string {
  if (!smooth.length) return "";
  if (smooth.every(Boolean)) return "smooth";
  return smooth.some(Boolean) ? "" : "corner";
}

/** How this thickness sits beside other letters', as a pill. */
function Compared({ to }: { to: NonNullable<ReturnType<typeof compareThickness>> }) {
  if ("same" in to) return <span className="pill pill-group">{t("Same as {glyphs}", { glyphs: to.same.join(", ") })}</span>;
  const words = to.diff < 0 ? t("{n} thinner than {glyph}", { n: -to.diff, glyph: to.name }) : t("{n} thicker than {glyph}", { n: to.diff, glyph: to.name });
  return <span className="pill">{words}</span>;
}

/** One titled block of the panel. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="inspector-section point-section" aria-label={title}><h3 className="inspector-title">{title}</h3>{children}</section>;
}

/** How full the curves beside the picked points are; applied when let go. */
function Tightness({ value, disabled, onApply }: { value: number | null; disabled: boolean; onApply: (percent: number) => void }) {
  const [held, setHeld] = useState<number | null>(null);
  const shown = held ?? value;
  const done = () => { if (held !== null) { onApply(held); setHeld(null); } };
  return (
    <label className="tightness">
      <span className="k-caption">{t("Tightness")}</span>
      <output className="k-caption">{shown ?? "–"}</output>
      <input type="range" min={1} max={Math.max(100, shown ?? 0)} value={shown ?? 50} disabled={disabled || value === null} aria-label={t("Tightness")}
        onChange={(e) => setHeld(Number(e.target.value))} onPointerUp={done} onKeyUp={done} onBlur={done} />
    </label>
  );
}

function useOthers(glyph: string, masterId: string, names: ReadonlySet<string>) {
  const [others, setOthers] = useState<{ name: string; all: Thickness[] }[]>([]);
  const peers = (PEERS.find((list) => list.includes(glyph)) ?? (/^\p{Lu}/u.test(glyph) ? PEERS[1] : PEERS[0])).filter((p) => p !== glyph && names.has(p)).join(" ");
  useEffect(() => {
    let live = true;
    Promise.all(peers.split(" ").filter(Boolean).map((name) => backend.glyphLayer(name, masterId).then((l) => ({ name, all: thicknesses(l.paths) }))))
      .then((list) => { if (live) setOthers(list); }, () => { if (live) setOthers([]); });
    return () => { live = false; };
  }, [peers, masterId]);
  return others;
}

/** The sections for picked points, in plain words (SMO-534). */
export function PointPanel({ paths, selection, locked, glyph, masterId, glyphNames, position, onTension, corners, runCommand, onPaths, onError }: Props) {
  const on = [...selection].map(parseKey).filter(([pi, ni]) => paths[pi]?.nodes[ni] && isOn(paths[pi].nodes[ni]));
  const one = on.length === 1 && selection.size === 1 ? on[0] : null;
  const smooth = on.map(([pi, ni]) => paths[pi].nodes[ni].smooth);
  // Which the points all are: "" when there are none, or they differ.
  const kind = kindOf(smooth);
  const setKind = (to: string) => {
    const want = to === "smooth";
    const next = toggleSmooth(paths, new Set(on.filter(([pi, ni]) => paths[pi].nodes[ni].smooth !== want).map(([pi, ni]) => nodeKey(pi, ni))));
    if (next) onPaths(next);
  };

  // The handles either side of a single point: the one coming in, the one going out.
  const handles = one ? [-1, 1].map((d) => {
    const path = paths[one[0]];
    const count = path.nodes.length;
    const at = path.closed ? (one[1] + d + count) % count : one[1] + d;
    const node = path.nodes[at];
    return node && !isOn(node) ? { at, info: handleInfo(path, at) } : null;
  }) : [];
  const [inward, outward] = handles;
  const match = () => {
    if (!one || !inward?.info || !outward?.info) return;
    const length = (inward.info.length + outward.info.length) / 2;
    onPaths(setHandleLength(setHandleLength(paths, one[0], inward.at, length), one[0], outward.at, length));
  };

  const straight = straighten(paths, selection);
  const opened = one ? openAt(paths, one[0], one[1]) : null;
  const others = useOthers(glyph, masterId, glyphNames);
  const mine = one ? thicknessAt(paths, one[0], one[1]) : null;
  // The glyph's stem beside an arch or bar, so both are checked at once.
  const stem = mine && mine.axis !== "stem" ? thicknesses(paths).find((x) => x.axis === "stem") : undefined;
  // From a corner, "across" can run the whole length of a stem: several stems thick is no bar or arch.
  const measures = [stem, mine].filter((x): x is Thickness => !!x && !(stem && x !== stem && x.width > stem.width * 3));
  // One picked point stands for the curves either side of it.
  const curves = new Set(selection);
  if (one) for (const h of handles) if (h) curves.add(nodeKey(one[0], h.at));
  const tension = currentTension(paths, curves);
  const top = one ? Math.max(...paths[one[0]].nodes.filter(isOn).map((n) => n.y)) : 0;
  const barLabel = one && paths[one[0]].nodes[one[1]].smooth && paths[one[0]].nodes[one[1]].y >= top - 1 ? t("Arch at top") : t("Bar or arch here");

  const button = (label: string, onClick: () => void, off = false, title?: string) => (
    <button type="button" className="btn btn-secondary btn-sm" title={title} disabled={locked || off} onClick={onClick}>{label}</button>
  );
  const command = (label: string, name: EditCommand, old: string) => button(label, () => runCommand(name), false, old);

  return (<>
    <Part title={t("Point")}>
      <Segmented label={t("Point type")} value={kind} disabled={locked || !on.length} onChange={setKind}
        options={[{ value: "corner", label: t("Corner") }, { value: "smooth", label: t("Smooth") }]} />
      {position}
      {(inward || outward) && one && <div className="inspector-fields point-handles">
        {inward?.info && <MetricField onInvalid={onError} decimals label={t("Handle in")} disabled={locked} value={inward.info.length} onCommit={(v) => onPaths(setHandleLength(paths, one[0], inward.at, v))} />}
        {outward?.info && <MetricField onInvalid={onError} decimals label={t("Handle out")} disabled={locked} value={outward.info.length} onCommit={(v) => onPaths(setHandleLength(paths, one[0], outward.at, v))} />}
      </div>}
      <div className="point-grid">
        {button(t("Match both handles"), match, !inward?.info || !outward?.info)}
        {button(t("Make first point"), () => runCommand("make-node-first"), !one, t("Make Point First"))}
      </div>
    </Part>
    <Part title={t("Curve")}>
      <Tightness value={tension ? Math.round(tension.percent) : null} disabled={locked} onApply={(percent) => onTension(curves, percent)} />
      <div className="point-grid is-three">
        {button(t("Smoother"), () => runCommand("super-smooth"), !on.length, t("Super-smooth"))}
        {button(t("Even out"), () => runCommand("harmonize"), false, t("Harmonize"))}
        {button(t("Straighten"), () => { if (straight) onPaths(straight, true); }, !straight)}
      </div>
    </Part>
    {corners}
    <Part title={t("Path")}>
      <div className="point-grid">
        {command(t("Clean up"), "tidy-up", t("Tidy up Paths"))}
        {command(t("Fix direction"), "correct-direction", t("Correct Path Direction"))}
        {command(t("Points at extremes"), "add-extremes", t("Add Extremes"))}
        {command(t("Reverse"), "reverse-contours", t("Reverse Selected Contours"))}
        {button(t("Open here"), () => { if (opened) onPaths(opened, true); }, !opened)}
        {command(t("Join ends"), "close-open-paths", t("Close Open Paths"))}
        {command(t("Round to units"), "round-coordinates", t("Round Coordinates"))}
        {command(t("Remove overlap"), "remove-overlap", t("Remove Overlap"))}
      </div>
    </Part>
    {mine && (
      <Part title={t("Measure")}>
        {measures.map((m) => {
          const compared = compareThickness(m, others);
          return (
            <p key={m.axis} className="point-measure">
              <span>{m.axis === "stem" ? t("Stem here") : barLabel}</span>
              <b>{m.width}</b>
              {compared && <Compared to={compared} />}
            </p>
          );
        })}
      </Part>
    )}
  </>);
}
