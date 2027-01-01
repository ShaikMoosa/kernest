// The Draw panel's word for "In a word" and letter for "Same as".

/** The glyph whose spacing this one most likely shares, or null. */
export function sameAs(name: string, names: ReadonlySet<string>): string | null {
  const first = name[0] ?? "";
  // A letter, an accented or a suffixed one: "n", "eacute", "a.sc".
  if (!/^[a-zA-Z]/.test(name) || (name.length > 1 && !/^[a-zA-Z](acute|grave|circumflex|dieresis|tilde|ring|caron|cedilla|macron|breve|ogonek|dotaccent|slash)?(\..+)?$/.test(name))) return null;
  const pairs: Record<string, string> = { n: "m", o: "c", H: "I", O: "Q" };
  const partner = (name.length === 1 && pairs[name]) || (first === first.toUpperCase()
    ? ("CGOQ".includes(first) ? "O" : "H")
    : ("cdeoq".includes(first) ? "o" : "n"));
  return partner !== name && names.has(partner) ? partner : null;
}

const WORDS = [
  "noon", "humour", "hello", "minimum", "nonsense", "roof", "level", "lull", "mule", "hoop",
  "abbey", "coffee", "dodge", "giggle", "jazz", "kayak", "puppy", "quiet", "savvy", "waxwork", "yearly", "fizz",
  "HOH", "NOON", "HELLO", "LEVEL", "TOTAL", "VAIN", "AVOW", "HILL", "ABBEY", "CACAO", "DODGE", "FIFTH", "GIGGLE", "JAZZ", "KAYAK", "MUMMY", "PUPPY", "QUIET", "ROOF", "SASSY", "WAXWORK", "YEARLY",
];

/** A word with `letter` in it, spelled with glyphs that are drawn. */
export function wordWith(letter: string, drawn: ReadonlySet<string>): string {
  const word = WORDS.find((w) => w.includes(letter) && [...w].every((c) => drawn.has(c)));
  if (word) return word;
  const upper = letter !== letter.toLowerCase();
  const [a, b] = upper ? ["H", "O"] : ["n", "o"];
  return `${drawn.has(a) ? a + a : ""}${letter}${drawn.has(b) ? b + b : ""}`;
}
