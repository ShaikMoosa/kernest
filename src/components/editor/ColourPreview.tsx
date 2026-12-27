import { useEffect, useState } from "react";
import { ColorGlyph } from "../ColorGlyph";
import { backend, type LayerView } from "../../lib/backend";
import { pathsToSvg } from "../../lib/outline";
import { t } from "../../lib/i18n";

interface Props {
  glyph: string;
  masterId: string;
  glyphNames: ReadonlySet<string>;
  palette: string[];
  version: number;
  /** The glyph as it is now, so an edit shows without waiting. */
  layer: LayerView;
}

/** A short word with this glyph first, on a light and on a dark ground (SMO-538). */
export function ColourPreview({ glyph, masterId, glyphNames, palette, version, layer }: Props) {
  const rest = /^\p{Lu}$/u.test(glyph) ? ["I", "L", "T"] : ["i", "l", "t"];
  const names = rest.filter((n) => n !== glyph && glyphNames.has(n)).join(" ");
  const [others, setOthers] = useState<LayerView[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all(names.split(" ").filter(Boolean).map((n) => backend.glyphLayer(n, masterId)))
      .then((list) => { if (live) setOthers(list); }, () => { if (live) setOthers([]); });
    return () => { live = false; };
  }, [names, masterId, version]);

  const word = [layer, ...others];
  const width = word.reduce((sum, l) => sum + l.width, 0);
  const { ascender, descender } = layer.metrics;
  const starts = word.map((_, i) => word.slice(0, i).reduce((sum, l) => sum + l.width, 0));
  return (
    <div className="colour-preview" dir="ltr">
      {["light", "dark"].map((ground) => (
        <svg key={ground} className={`is-${ground}`} viewBox={`0 ${-ascender} ${Math.max(width, 1)} ${ascender - descender}`}>
          <title>{ground === "light" ? t("On a light background") : t("On a dark background")}</title>
          {word.map((l, i) => (
            <g key={l.glyph} transform={`translate(${starts[i]} 0)`}>
              {l.colorLayers?.length
                ? <ColorGlyph layers={l.colorLayers} palette={palette} />
                : <path transform="scale(1,-1)" fill="currentColor" d={pathsToSvg(l.paths) + l.components.map((c) => c.svg).join("")} />}
            </g>
          ))}
        </svg>
      ))}
    </div>
  );
}
