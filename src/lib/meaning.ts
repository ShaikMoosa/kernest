// Search by meaning (SMO-541): finds what someone is after from everyday words, with a
// word list of our own, so it works offline.

/** Something a person may want to do, and the everyday words for it. */
export interface Intent {
  /** Words for it, separated by spaces. */
  words: string;
  /** What it does, in one line. */
  why: string;
  /** Menu commands (by their label), places in the app and Handbook anchors, best first. */
  /** `letter`: the command only works with a letter open. */
  targets: ({ command: string; letter?: boolean } | { place: string } | { help: string })[];
}

// Accents and vowel marks are often left out when typing, so neither side keeps them.
// Arabic's hamza stays: without it "أسمك" (thicker) reads as "اسمك" (your name).
const plain = (text: string) => text.toLowerCase()
  .normalize("NFD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
  .replace(/[\u064b-\u0652]/g, "");
const split = (text: string) => plain(text).split(/[\s,.?!;:"'“”()¿¡،؟。，？！]+/).filter(Boolean);

/** Without a plural's "s" and a final vowel: Spanish "apretadas" and "apretado". */
const stem = (word: string) => word.replace(/s$/, "").replace(/[aeo]$/, "");

// Scripts written without spaces between words.
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff]/;
const LATIN = /^[\p{Script=Latin}\p{N}-]+$/u;

function sameWord(typed: string, word: string): boolean {
  if (typed === word) return true;
  // Short words would match half the list: "a", "on".
  if (typed.length < 3) return false;
  if (word.startsWith(typed)) return true;
  // "bolder", "kerned"; other scripts add to the front as well, as Arabic does.
  if (LATIN.test(typed)) {
    if (stem(typed).length >= 4 && stem(typed) === stem(word)) return true;
    return word.length >= 4 && typed.startsWith(word) && typed.length - word.length <= 3;
  }
  return word.length >= 3 && typed.includes(word);
}

/** Whether what was typed is the start of a command's own name. Those go first: Enter
 *  after "Cut" must cut, whatever else the word can mean. */
export function namedBy(label: string, query: string): boolean {
  const typed = plain(query).trim();
  return typed !== "" && plain(label).startsWith(typed);
}

/** The intents a query is about: every word that carries meaning has to fit. */
export function meant(intents: Intent[], query: string, filler: string): Intent[] {
  if (UNSPACED.test(query)) {
    return intents.filter((i) => split(i.words).some((word) => query.includes(word)));
  }
  const skip = new Set(split(filler));
  // A letter or two, such as the "n" in "letters from n", says nothing by itself.
  const typed = split(query).filter((w) => !skip.has(w) && !(w.length < 3 && LATIN.test(w)));
  if (!typed.length) return [];
  return intents.filter((i) => {
    const words = split(i.words);
    return typed.every((w) => words.some((word) => sameWord(w, word)));
  });
}
