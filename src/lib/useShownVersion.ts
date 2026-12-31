import { useState } from "react";

/**
 * The font's version as a view last saw it on screen. A hidden tab stays mounted,
 * and reading a large font again after each edit for nothing holds up the edit.
 */
export function useShownVersion(latest: number, shown: boolean): number {
  const [version, setVersion] = useState(latest);
  if (shown && version !== latest) setVersion(latest);
  return version;
}
