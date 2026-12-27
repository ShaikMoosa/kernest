// One Edit View tab (SMO-463): a line of text that is typed into (Text tool) or
// whose glyphs are edited in place, with the rest of the line around them.
import { useEffect, useState, type ReactNode } from "react";
import type { Placed, Spot } from "../lib/lineEdit";
import type { Tool } from "./EditToolbar";

export interface View { s: number; ox: number; oy: number }

/** What the line gives its two halves. */
export interface LineText {
  active: boolean;
  /** The glyph being edited, or null while typing. */
  editing: Spot | null;
  onEdit: (at: Spot, tool?: Tool) => void;
  onPlaced: (placed: Placed | null) => void;
}
export interface LineEditor {
  placed: Placed;
  startView?: View;
  /** The tool picked in the text's tool bar. */
  startTool?: Tool;
  onView: (view: View) => void;
  onPick: (at: Spot) => void;
  onTextMode: () => void;
}

interface Props {
  active: boolean;
  /** The tab opens editing the first glyph of its text. */
  startEditing: boolean;
  /** The glyph being edited changed; null in text mode. */
  onEditing: (name: string | null) => void;
  text: (line: LineText) => ReactNode;
  editor: (edit: LineEditor) => ReactNode;
}

export function LineTab({ active, startEditing, onEditing, text, editor }: Props) {
  const [editing, setEditing] = useState<Spot | null>(startEditing ? { line: 0, index: 0 } : null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  // The editor's canvas position, kept outside state so panning doesn't redraw the line.
  const [canvas] = useState(() => {
    let view: View | undefined;
    return { get: () => view, set: (v: View) => { view = v; } };
  });
  // Where the next glyph's canvas starts, so picking a neighbour doesn't move the line.
  const [start, setStart] = useState<View>();
  const [startTool, setStartTool] = useState<Tool>();
  const ready = editing && placed && placed.line === editing.line && placed.index === editing.index ? placed : null;
  const name = ready?.name ?? null;
  useEffect(() => {
    // While the line is loading the tab keeps the name it was opened with.
    if (name || !editing) onEditing(name);
  }, [name, editing, onEditing]);

  const pick = (at: Spot) => {
    const to = ready?.around.find((g) => g.line === at.line && g.index === at.index);
    const v = canvas.get();
    setStart(to && v ? { s: v.s, ox: v.ox + to.x * v.s, oy: v.oy - to.y * v.s } : undefined);
    setEditing(at);
  };
  const onPlaced = (next: Placed | null) => {
    setPlaced(next);
    // The glyph is gone (deleted, or the text changed): back to the text.
    if (!next) setEditing(null);
  };

  return (
    <>
      <div className="line-text" hidden={editing !== null}>
        {text({ active: active && editing === null, editing, onEdit: (at, tool) => { setStart(undefined); setStartTool(tool); setEditing(at); }, onPlaced })}
      </div>
      {ready && (
        <div className="line-editor" key={`${ready.line}:${ready.index}:${ready.name}`}>
          {editor({
            placed: ready,
            startView: start,
            startTool,
            onView: canvas.set,
            onPick: pick,
            onTextMode: () => { setStart(undefined); setEditing(null); },
          })}
        </div>
      )}
    </>
  );
}
