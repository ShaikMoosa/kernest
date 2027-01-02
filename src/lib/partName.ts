/** A part's name without the `_part.`, `_corner.` or `_brush.` in front. */
export const partName = (name: string) => name.replace(/^_(part|corner|cap|segment|brush)\./, "") || name;
