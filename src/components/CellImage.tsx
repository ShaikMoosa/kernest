import { useEffect, useRef, useState } from "react";
import { backend, type LayerImage } from "../lib/backend";
import { shownPart } from "../lib/imageTransform";

interface Picture { url: string; width: number; height: number }

/** The longer side of a cell's copy of a picture, in pixels. */
const SIDE = 240;

/** Small copies of the pictures already read, so scrolling back doesn't read the files again. */
const cache = new Map<string, Promise<Picture | null>>();

async function shrink(glyph: string, masterId: string): Promise<Picture | null> {
  const data = await backend.layerImageData(glyph, masterId);
  if (!data?.dataUrl || !data.width || !data.height) return null;
  const image = new Image();
  image.src = data.dataUrl;
  await image.decode();
  const scale = Math.min(1, SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  // The size on the canvas stays the picture's own, whatever the copy's is.
  return { url: canvas.toDataURL(), width: data.width, height: data.height };
}

/** A glyph's placed image inside a Font View cell's drawing, read once the cell is near. */
export function CellImage({ glyph, masterId, fontPath, image, faint }: { glyph: string; masterId: string; fontPath: string; image: LayerImage; faint: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const key = [fontPath, masterId, glyph, image.path].join("\n");
  // Kept with the key it was read for, so another image never shows the last one.
  const [read, setRead] = useState<{ key: string; picture: Picture | null } | null>(null);
  const picture = read?.key === key ? read.picture : null;

  useEffect(() => {
    let live = true;
    const load = () => {
      let found = cache.get(key);
      if (!found) {
        found = shrink(glyph, masterId).catch(() => null);
        cache.set(key, found);
        // A picture that couldn't be read is tried again next time.
        void found.then((p) => { if (!p) cache.delete(key); });
      }
      void found.then((picture) => { if (live) setRead({ key, picture }); });
    };
    const cell = ref.current?.ownerSVGElement;
    if (!cell || typeof IntersectionObserver === "undefined") {
      load();
      return () => { live = false; };
    }
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen.disconnect();
        load();
      }
    }, { rootMargin: "200px" });
    seen.observe(cell);
    return () => { live = false; seen.disconnect(); };
  }, [key, glyph, masterId]);

  const [x, y, w, h] = picture ? shownPart(image, picture.width, picture.height) : [0, 0, 0, 0];
  const clip = `cellimg-${glyph.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  return (
    <g ref={ref} transform="scale(1,-1)" className={faint ? "cell-image is-faint" : "cell-image"}>
      {picture && (
        <g transform={`translate(${image.x} ${image.y}) rotate(${image.angle ?? 0}) scale(${image.scaleX} ${-image.scaleY})`}>
          <clipPath id={clip}><rect x={x} y={-(y + h)} width={w} height={h} /></clipPath>
          <image href={picture.url} x={0} y={-picture.height} width={picture.width} height={picture.height} clipPath={`url(#${clip})`} preserveAspectRatio="none" />
        </g>
      )}
    </g>
  );
}
