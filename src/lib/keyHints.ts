// "Learn as you go": keys shown on buttons, and a reminder of a key once, after the
// third click of its button.

export interface Hints {
  showKeys: boolean;
  remind: boolean;
}

const STORE = "kernest.keyHints";
const CLICKS = "kernest.keyClicks";
const CHANGED = "kernest:hints";
/** The event a reminder is sent as, with the keys in `detail`. */
export const REMINDER = "kernest:keyhint";

function read<T>(key: string): Partial<T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not kept beyond this session.
  }
}

export function loadHints(): Hints {
  const h = read<Hints>(STORE);
  return { showKeys: h.showKeys !== false, remind: h.remind !== false };
}

export function saveHints(hints: Hints) {
  write(STORE, hints);
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeHints(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

export const showKeysOn = () => loadHints().showKeys;

/** Counts a click of a command's button; true on the third, and never again. */
export function countClick(id: string): boolean {
  const counts = read<Record<string, number>>(CLICKS) as Record<string, number>;
  const count = (counts[id] ?? 0) + 1;
  if (count > 3) return false;
  write(CLICKS, { ...counts, [id]: count });
  return count === 3;
}

/** A button was clicked. Only a pointer's click counts: a key's has no count. */
export function clicked(id: string, keys: string, event: { detail: number }) {
  if (event.detail > 0 && keys && loadHints().remind && countClick(id)) window.dispatchEvent(new CustomEvent(REMINDER, { detail: keys }));
}
