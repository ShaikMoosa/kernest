import { useEffect, useRef, useState } from "react";
import { backend, type Location } from "./backend";

/** The font as it would export, loaded as a web font so the web view shapes it. */
export function useFace(masterId: string, location: Location | undefined, version: number, on: boolean, onError: (e: string) => void) {
  const [family, setFamily] = useState("");
  const face = useRef<FontFace | null>(null);
  const at = JSON.stringify(location ?? null);
  useEffect(() => {
    if (!on || !masterId) return;
    let live = true;
    const id = setTimeout(() => {
      const name = `kernest-screen-${crypto.randomUUID()}`;
      backend.previewFontBytes(masterId, JSON.parse(at) ?? undefined)
        .then((bytes) => new FontFace(name, bytes).load())
        .then((loaded) => {
          if (!live) return;
          if (face.current) document.fonts.delete(face.current);
          document.fonts.add(loaded);
          face.current = loaded;
          setFamily(name);
          onError("");
        })
        .catch((e) => { if (live) onError(String(e)); });
    }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [masterId, at, version, on, onError]);
  useEffect(() => () => { if (face.current) document.fonts.delete(face.current); }, []);
  return family;
}
