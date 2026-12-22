// SMO-465: where Kernest takes another font from, it offers the fonts open in other
// windows as well as a file.
import { backend, type OpenFont } from "./backend";

/** The path picked, "file" for the file dialog, or null to cancel. */
type Ask = (fonts: OpenFont[]) => Promise<string | null>;

let host: Ask | null = null;

export function setFontSourceHost(ask: Ask | null): void {
  host = ask;
}

/** A font to read: one that is open in another window, or a file from `fromFile`. */
export async function pickFontSource(fromFile: () => Promise<string | null>): Promise<string | null> {
  const fonts = await backend.openFonts();
  if (!fonts.length || !host) return fromFile();
  const picked = await host(fonts);
  return picked === "file" ? fromFile() : picked;
}
