import type { ReactNode } from "react";
import { PanelSection } from "../ui/PanelSection";

interface Props {
  /** A key to remember whether it is folded, shared by every glyph. */
  id: string;
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** A section of the new layout's right panel: one line when folded (SMO-534). */
export function Fold({ id, title, summary, defaultOpen, children }: Props) {
  return <PanelSection storageKey={`kernest.drawPanel.${id}`} title={title} summary={summary} defaultOpen={defaultOpen}>{children}</PanelSection>;
}
