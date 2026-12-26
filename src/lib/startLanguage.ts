/** Which language the interface starts in. Kept apart from i18n.ts so it can be tested. */
import type { Lang } from "./i18n";

/** The saved choice wins; otherwise the system language, if it is translated. */
export function startLanguage(saved: string | null, system: string): Lang {
  if (saved === "en" || saved === "es" || saved === "ar" || saved === "zh") return saved;
  const sys = system.toLowerCase();
  // Only Simplified Chinese is translated; Traditional Chinese systems stay in English.
  if (/^zh(-(cn|sg|my|hans.*))?$/.test(sys)) return "zh";
  const short = sys.slice(0, 2);
  return short === "es" || short === "ar" ? short : "en";
}
