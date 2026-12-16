import { t } from "../lib/i18n";

interface Props {
  metrics: { ascender: number; capHeight: number; xHeight: number; descender: number };
  zones: { position: number; size: number }[];
}

/** A small drawing of a master's heights, so the numbers above it mean something. */
export function HeightsDrawing({ metrics, zones }: Props) {
  const top = Math.max(metrics.ascender, metrics.capHeight, metrics.xHeight, 0);
  const bottom = Math.min(metrics.descender, 0);
  const span = top - bottom || 1;
  const y = (v: number) => 14 + ((top - v) / span) * 112;
  const lines = [
    { key: "ascender", label: t("Ascender"), value: metrics.ascender },
    { key: "capHeight", label: t("Cap height"), value: metrics.capHeight },
    { key: "xHeight", label: t("x-height"), value: metrics.xHeight },
    { key: "baseline", label: t("Baseline"), value: 0 },
    { key: "descender", label: t("Descender"), value: metrics.descender },
  ];
  // Heights that sit close together would print their names on top of each other.
  const sorted = Array.from(lines);
  sorted.sort((first, second) => second.value - first.value);
  const placed: ((typeof lines)[number] & { textY: number })[] = [];
  for (const line of sorted) placed.push({ ...line, textY: Math.max(y(line.value) + 4, (placed.at(-1)?.textY ?? -Infinity) + 14) });
  return (
    <svg className="heights-drawing" viewBox="0 0 320 150">
      <title>{lines.map((l) => `${l.label} ${l.value}`).join(", ")}</title>
      {zones.map((z, i) => <rect key={i} className="heights-zone" x={0} width={200} y={Math.min(y(z.position), y(z.position + z.size))} height={Math.abs(y(z.position) - y(z.position + z.size))} />)}
      {/* A capital, a letter with an ascender, an x-height letter and one with a descender. */}
      <path className="heights-letter" d={`M20 ${y(0)}V${y(metrics.capHeight)}M20 ${y(metrics.capHeight / 2)}H48M48 ${y(0)}V${y(metrics.capHeight)}`} />
      <path className="heights-letter" d={`M74 ${y(0)}V${y(metrics.ascender)}M74 ${y(metrics.xHeight)}H98V${y(0)}`} />
      <path className="heights-letter" d={`M122 ${y(0)}L146 ${y(metrics.xHeight)}M122 ${y(metrics.xHeight)}L146 ${y(0)}`} />
      <path className="heights-letter" d={`M170 ${y(metrics.descender)}V${y(metrics.xHeight)}H194V${y(0)}H170`} />
      {placed.map((l) => (
        <g key={l.key}>
          <line className="heights-line" x1={0} x2={204} y1={y(l.value)} y2={y(l.value)} />
          <text className="heights-label" x={212} y={l.textY}>{l.label} {`\u2066${l.value}\u2069`}</text>
        </g>
      ))}
    </svg>
  );
}
