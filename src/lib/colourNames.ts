// A colour's everyday name, worked out from the colour itself (D22). The names
// are English; the page translates them.

export type ColourName = "Black" | "White" | "Grey" | "Red" | "Coral" | "Orange" | "Yellow" | "Green" | "Teal" | "Blue" | "Navy" | "Purple" | "Pink" | "Brown";

export function colourName(hex: string): ColourName {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const high = Math.max(r, g, b), low = Math.min(r, g, b), span = high - low;
  const light = (high + low) / 2;
  const saturation = span ? span / (1 - Math.abs(2 * light - 1)) : 0;
  if (light < 0.1) return "Black";
  if (light > 0.92) return "White";
  if (saturation < 0.12) return "Grey";
  const hue = (60 * (high === r ? (g - b) / span : high === g ? (b - r) / span + 2 : (r - g) / span + 4) + 360) % 360;
  if (hue >= 345 || hue < 8) return light > 0.75 ? "Pink" : "Red";
  if (hue < 45 && light < 0.4) return "Brown";
  if (hue < 22) return "Coral";
  if (hue < 40) return "Orange";
  if (hue < 70) return "Yellow";
  if (hue < 165) return "Green";
  if (hue < 195) return "Teal";
  if (hue < 245) return light < 0.3 ? "Navy" : "Blue";
  return hue < 315 ? "Purple" : "Pink";
}
