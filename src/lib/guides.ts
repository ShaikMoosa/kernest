/** Guide helpers (SMO-484), apart from the editor so they can be tested. */

/** Whether a master's guide limited to `pattern` shows in the glyph `name`. */
export function guideShows(pattern: string | undefined, name: string): boolean {
  const words = (pattern ?? "").split(/[\s,]+/).filter(Boolean);
  if (!words.length) return true;
  return words.some((word) => {
    const parts = word.split("*");
    if (parts.length === 1) return word === name;
    if (!name.startsWith(parts[0])) return false;
    let at = parts[0].length;
    for (const part of parts.slice(1, -1)) {
      const found = name.indexOf(part, at);
      if (found < 0) return false;
      at = found + part.length;
    }
    return name.length - at >= parts[parts.length - 1].length && name.endsWith(parts[parts.length - 1]);
  });
}

/** The angle (0–180°) of the line from a guide's point to `to`; Shift keeps to 15° steps. */
export function guideAngle(from: { x: number; y: number }, to: { x: number; y: number }, snap: boolean): number {
  const degrees = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const turned = snap ? Math.round(degrees / 15) * 15 : Math.round(degrees * 10) / 10;
  return ((turned % 180) + 180) % 180;
}
