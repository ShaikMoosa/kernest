import { useCallback, useEffect, useState } from "react";
import { SelectionBar, type BarAction } from "../ui/SelectionBar";
import { ContextMenu } from "../ContextMenu";
import type { MenuItem } from "../TitleBar";
import { isOn, nodeKey, parseKey, pathsToSvg, svgBounds, type EditPath } from "../../lib/outline";
import { levelHandles, toggleSmooth } from "../../lib/editTools";
import { openAt } from "../../lib/pathGestures";
import { wholeShapes } from "../../lib/pointTools";
import { t } from "../../lib/i18n";
import type { Comp, EditCommand, Pt, View } from "./shared";

interface Props {
  paths: EditPath[];
  selection: ReadonlySet<string>;
  comps: Comp[];
  compSel: ReadonlySet<number>;
  view: View;
  size: { w: number; h: number };
  runCommand: (name: EditCommand) => void;
  /** Shows new paths and saves them; `deselect` when the old point numbers no longer hold. */
  onPaths: (next: EditPath[], deselect?: boolean) => void;
  onFlip: (how: { mh?: boolean; mv?: boolean }) => void;
  onMask: (path: number, mask: boolean) => void;
  /** Opens the glyph's colour layer. */
  onColour: () => void;
  onSwap: (component: number) => void;
  onEditPart?: (base: string) => void;
  onShowUses?: (base: string) => void;
  onDecompose: (components: number[]) => void;
  /** Opens the canvas's right-click menu, which has everything else. */
  onMore: (at: Pt, node: [number, number] | null, path: number | null, comp: number | null) => void;
}

/** Where the bar goes: above the selection, else below it, and always inside the canvas. */
function Float({ box, size, label, actions }: { box: { left: number; right: number; top: number; bottom: number }; size: { w: number; h: number }; label: string; actions: BarAction[] }) {
  const [width, setWidth] = useState(0);
  // The bar's width, which its buttons decide, to centre it on the selection.
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.offsetWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Out of the way while something is dragged on the canvas.
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const down = (e: PointerEvent) => { if ((e.target as Element | null)?.closest?.("svg.canvas")) setDragging(true); };
    const up = () => setDragging(false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);
  const outside = box.right < 0 || box.bottom < 0 || size.w < box.left || size.h < box.top;
  if (outside) return null;
  // 28 clears the rotate handles; the bar is 38 high; the tool bar takes the bottom 80.
  const above = box.top - 28 - 38;
  const top = Math.max(8, Math.min(above >= 8 ? above : box.bottom + 28, size.h - 80 - 38));
  const left = Math.max(8, Math.min((box.left + box.right) / 2 - width / 2, size.w - width - 8));
  return (
    <div ref={ref} className="draw-selection-bar" style={{ top, left, visibility: dragging ? "hidden" : undefined }}>
      <SelectionBar label={label} actions={actions} />
    </div>
  );
}

/** The actions for the selected shapes, points or components (SMO-534). */
export function DrawSelectionBar({ paths, selection, comps, compSel, view, size, runCommand, onPaths, onFlip, onMask, onColour, onSwap, onEditPart, onShowUses, onDecompose, onMore }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  if (!selection.size && !compSel.size) return null;
  const keys = [...selection].map(parseKey).filter(([pi, ni]) => paths[pi]?.nodes[ni]);
  const touched = [...new Set(keys.map(([pi]) => pi))];
  const chosen = [...compSel].filter((i) => comps[i]);
  const on = keys.filter(([pi, ni]) => isOn(paths[pi].nodes[ni]));
  const whole = wholeShapes(paths, selection);

  const boxes = chosen.map((i) => svgBounds(comps[i].svg));
  if (keys.length) boxes.push(svgBounds(pathsToSvg(whole ? touched.map((pi) => paths[pi]) : [{ closed: false, nodes: keys.map(([pi, ni]) => ({ ...paths[pi].nodes[ni], kind: "line" as const })) }])));
  const found = boxes.filter((b) => b !== null);
  if (!found.length) return null;
  const box = {
    left: view.ox + Math.min(...found.map((b) => b.minX)) * view.s,
    right: view.ox + Math.max(...found.map((b) => b.maxX)) * view.s,
    top: view.oy - Math.max(...found.map((b) => b.maxY)) * view.s,
    bottom: view.oy - Math.min(...found.map((b) => b.minY)) * view.s,
  };
  // A single point carries its badge, which the bar stays above.
  if (on.length === 1 && keys.length === 1 && !chosen.length) box.top -= 24;

  const open = (button: HTMLElement, items: MenuItem[]) => {
    const r = button.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items });
  };
  const flip: BarAction = { id: "flip", label: `${t("Flip")} ▾`, menu: true, onSelect: (b) => open(b, [
    { label: t("Flip horizontally"), onSelect: () => onFlip({ mh: true }) },
    { label: t("Flip vertically"), onSelect: () => onFlip({ mv: true }) },
  ]) };
  const more: BarAction = { id: "more", label: "⋯", name: t("More actions"), menu: true, onSelect: (b) => {
    const r = b.getBoundingClientRect();
    const node = !whole && on.length ? on[0] : null;
    onMore({ x: r.left, y: r.bottom + 4 }, node, touched[0] ?? null, chosen[0] ?? null);
  } };

  let actions: BarAction[];
  let label: string;
  if (chosen.length && !keys.length) {
    const one = chosen.length === 1 ? chosen[0] : null;
    label = t("Component");
    actions = [
      ...(one !== null ? [{ id: "swap", label: `${t("Swap")} ▾`, disabled: comps[one].locked, onSelect: () => onSwap(one) }] : []),
      ...(one !== null && onEditPart ? [{ id: "edit", label: t("Edit part"), onSelect: () => onEditPart(comps[one].base) }] : []),
      flip,
      { id: "separate", label: t("Make separate"), onSelect: () => onDecompose(chosen) },
      ...(one !== null && onShowUses ? [{ id: "uses", label: t("Show uses"), separatorBefore: true, onSelect: () => onShowUses(comps[one].base) }] : []),
      more,
    ];
  } else if (whole) {
    label = t("Selected shapes");
    const closed = paths.filter((p) => p.closed && !p.locked).length;
    const only = touched.length === 1 && !chosen.length ? paths[touched[0]] : undefined;
    actions = [
      { id: "join", label: t("Join|shapes"), disabled: closed < 1, onSelect: () => runCommand("union") },
      { id: "cut", label: t("Cut out"), disabled: closed < 2, onSelect: () => runCommand("subtract") },
      ...(only ? [{ id: "mask", label: t("Mask"), pressed: !!only.mask, disabled: !only.closed || only.locked, onSelect: () => onMask(touched[0], !only.mask) }] : []),
      flip,
      { id: "part", label: t("Make part"), separatorBefore: true, onSelect: () => runCommand("component-from-selection") },
      { id: "colour", label: t("Colour"), onSelect: onColour },
      more,
    ];
  } else {
    label = t("Selected points");
    const nodes = on.map(([pi, ni]) => paths[pi].nodes[ni]);
    const setSmooth = (smooth: boolean) => {
      const next = toggleSmooth(paths, new Set(on.filter(([pi, ni]) => paths[pi].nodes[ni].smooth !== smooth).map(([pi, ni]) => nodeKey(pi, ni))));
      if (next) onPaths(next);
    };
    const level = levelHandles(paths, selection);
    const broken = on.length === 1 && !chosen.length ? openAt(paths, on[0][0], on[0][1]) : null;
    actions = [
      ...(nodes.length ? [
        { id: "corner", label: t("Corner"), pressed: nodes.every((n) => !n.smooth), onSelect: () => setSmooth(false) },
        { id: "smooth", label: t("Smooth"), pressed: nodes.every((n) => n.smooth), onSelect: () => setSmooth(true) },
        { id: "level", label: t("Level handles"), disabled: !level, onSelect: () => { if (level) onPaths(level); } },
        { id: "break", label: t("Break here"), disabled: !broken, onSelect: () => { if (broken) onPaths(broken, true); } },
        { id: "close", label: t("Close path"), separatorBefore: true, disabled: !touched.some((pi) => !paths[pi].closed), onSelect: () => runCommand("close-open-paths") },
      ] : []),
      { id: "delete", label: t("Delete"), onSelect: () => runCommand("delete") },
      more,
    ];
  }
  return (
    <>
      <Float box={box} size={size} label={label} actions={actions} />
      {menu && <ContextMenu x={menu.x} y={menu.y} label={label} items={menu.items} onClose={() => setMenu(null)} />}
    </>
  );
}
