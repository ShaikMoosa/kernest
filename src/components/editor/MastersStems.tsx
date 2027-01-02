import { useEffect, useState } from "react";
import { backend, type LayerView, type MasterFigures } from "../../lib/backend";
import { t } from "../../lib/i18n";
import type { ColumnMaster } from "./MasterPanes";
import { NumberField } from "./MastersPoints";

/**
 * Masters › "Stem and width": the glyph's usual upright stem, measured from the
 * outlines, and its advance width in each master, to see whether the weights step
 * evenly.
 */
export function MastersStems({ glyph, masters, masterId, edited, locked, onWidth, onStem, onError }: {
  glyph: string;
  masters: ColumnMaster[];
  /** The master on the canvas. */
  masterId: string;
  /** The layer on the canvas as saved: each change to it may change the figures. */
  edited: LayerView;
  locked: boolean;
  onWidth: (master: string, width: number) => Promise<unknown>;
  /** Gives the master's upright stems this width. */
  onStem: (master: string, width: number) => Promise<unknown>;
  onError: (e: unknown) => void;
}) {
  const [figures, setFigures] = useState<{ glyph: string; all: MasterFigures[] } | null>(null);
  useEffect(() => {
    let live = true;
    backend.masterFigures(glyph).then((all) => { if (live) setFigures({ glyph, all }); }, onError);
    return () => { live = false; };
  }, [glyph, edited, onError]);

  if (figures?.glyph !== glyph) return null;
  return (
    <section className="inspector-section masters-section">
      <h3 className="inspector-title">{t("Stem and width")}</h3>
      {masters.map((m) => {
        const f = figures.all.find((x) => x.master === m.id);
        if (!f) return null;
        return (
          <div key={m.id} className={`row points-master${m.id === masterId ? " is-current" : ""}`}>
            <bdi className="points-name">{m.name}</bdi>
            {/* No stem measured: an empty box that can't be typed in. */}
            <NumberField label="S" name={`${m.name} ${t("Stem width, measured from the outlines")}`} value={f.stem ?? undefined} disabled={locked || f.stem == null} onSave={(v) => onStem(m.id, v)} />
            <NumberField label="W" name={`${m.name} ${t("Width")}`} value={f.width} disabled={locked} onSave={(v) => onWidth(m.id, v)} />
          </div>
        );
      })}
    </section>
  );
}
