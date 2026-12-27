// SMO-537 · How well a palette colour shows on a background: the WCAG contrast
// ratio, with a see-through colour mixed into the background first.

/** Red, green, blue and opacity (0–1) of a #rrggbb or #rrggbbaa colour. */
export function rgba(hex: string): [number, number, number, number] {
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [at(1), at(3), at(5), hex.length === 9 ? at(7) / 255 : 1];
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** From 1 (invisible) to 21 (black on white). */
export function contrast(colour: string, background: string): number {
  const [r, g, b, a] = rgba(colour);
  const behind = rgba(background).slice(0, 3);
  const seen = [r, g, b].map((v, i) => v * a + behind[i] * (1 - a));
  const [hi, lo] = [luminance(seen), luminance(behind)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Large shapes, such as letters in a headline, need 3 to 1 to be read. */
export const READABLE = 3;
