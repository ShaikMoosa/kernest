// The short lessons on the Help page (SMO-541). They are part of the app, so they work offline.
import { t } from "./i18n";

export type LessonId = "overshoot" | "arches" | "kerning" | "colour";

export interface Lesson {
  id: LessonId;
  title: string;
  minutes: number;
  /** The button that goes to the screen the lesson talks about. */
  tryIt: string;
  parts: { heading: string; text: string }[];
}

export const lessons = (): Lesson[] => [
  { id: "overshoot", title: t("Why round letters are taller"), minutes: 2, tryIt: t("Open O"), parts: [
    { heading: t("The problem"), text: t("Put an O beside an H, both exactly the same height, and the O looks smaller. A flat edge meets the line along its whole width. A round one only touches it at one point.") },
    { heading: t("Overshoot"), text: t("So round shapes go a little past the line, above and below. Start with 1 to 2 percent of the height: in a font of 1000 units, about 10 to 15 units. Sharp points, as in A and V, usually need more.") },
    { heading: t("In Kernest"), text: t("Choose View › Show Alignment Zones. A ring marks a point inside a zone, where an overshoot should be. A gold diamond marks a point exactly on a line, and a warning triangle one that just misses. If nothing is shaded, add zones under Font settings › Masters and axes.") },
    { heading: t("Check by eye"), text: t("Type HOHO in Space. The O and the H should look the same height. Trust your eye over the numbers.") },
  ] },
  { id: "arches", title: t("Drawing smooth arches"), minutes: 4, tryIt: t("Open n"), parts: [
    { heading: t("Points at the ends of the curve"), text: t("Put points at the top, bottom, left and right of a curve, with their handles level or upright. Fewer points make smoother curves. Path › Add Extremes adds the ones you missed.") },
    { heading: t("The shoulder"), text: t("In n, the arch leaves the stem below the top and is thinner where they join. Without that, the join looks dark and heavy.") },
    { heading: t("Smooth, without a bump"), text: t("Double-click a point to switch between smooth and corner. Path › Harmonize moves smooth points so the curve flows through them evenly.") },
    { heading: t("Draw it once"), text: t("When n is right, open Glyphs › Guide to start h, m, u and r from it. Then set nnonn in Space and look for an arch that stands out.") },
  ] },
  { id: "kerning", title: t("Kerning in one evening"), minutes: 5, tryIt: t("Open Space"), parts: [
    { heading: t("Space first"), text: t("Spacing sets the room around every letter. Kerning only fixes the pairs that spacing can't. Get n, o, H and O right, then check nnonn and HHOHH. Suggested spacing can propose the other letters.") },
    { heading: t("Group letters that share a side"), text: t("O, C, G and Q look alike on the left, so one kerning value can serve them all. Space › Groups suggests groups like this.") },
    { heading: t("Work down the list"), text: t("In Space, Pairs to check lists common pairs that are not kerned yet. Next pair walks through them, and Use takes a suggested value. Alt+← and Alt+→ make the pair at the cursor tighter or looser.") },
    { heading: t("Look at words"), text: t("Read AVATAR, To, Wa and r. at a smaller size. Fix what jumps out and stop there. A few hundred pairs you have looked at beat thousands you haven't.") },
  ] },
  { id: "colour", title: t("Colour fonts"), minutes: 3, tryIt: t("Open Colour palettes"), parts: [
    { heading: t("What they are"), text: t("A colour letter is made of layers, each filled with a colour or a gradient. Apps that can't show colour use the ordinary black outline instead.") },
    { heading: t("A palette first"), text: t("Open Colour palettes under Font and choose Add palette. Changing a colour in a palette changes every letter that uses it.") },
    { heading: t("Then the layers"), text: t("Open a letter, choose Add in the bar under it, then Colour layer. The first starts as a copy of the outline. Draw each layer like any other; they stack from the bottom up.") },
    { heading: t("Share it"), text: t("Copy colours to… gives other letters the same paint. Export as usual: the colours go into the font file. Look at it on a light and a dark background first.") },
  ] },
];
