// The "Website code" on the Export screen's ready page (SMO-540): an @font-face rule
// for each style among the web fonts an export wrote.

export interface WebFace {
  /** Path inside the export folder, with forward slashes. */
  file: string;
  family: string;
  /** "400", or "100 900" for a variable font. */
  weight: string;
  italic: boolean;
}

const quoted = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const extension = (file: string) => file.slice(file.lastIndexOf(".") + 1).toLowerCase();

/** One rule for each font: a WOFF2 and a WOFF of the same one share it, WOFF2 first. */
export function webCss(faces: WebFace[]): string {
  const rules = new Map<string, WebFace[]>();
  for (const face of faces) {
    const key = face.file.slice(0, face.file.lastIndexOf("."));
    rules.set(key, [...(rules.get(key) ?? []), face]);
  }
  return [...rules.values()].map((files) => {
    const sources = [...files]
      .sort((a, b) => Number(extension(b.file) === "woff2") - Number(extension(a.file) === "woff2"))
      .map((f) => `url(${quoted(f.file)}) format('${extension(f.file)}')`)
      .join(",\n       ");
    // A WOFF 1.0 file can't be read for its weight, so the WOFF2 one speaks first.
    const { family, weight, italic } = files.find((f) => extension(f.file) === "woff2") ?? files[0];
    return `@font-face {\n  font-family: ${quoted(family)};\n  src: ${sources};\n  font-weight: ${weight};\n  font-style: ${italic ? "italic" : "normal"};\n}`;
  }).join("\n");
}
