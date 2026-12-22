import { useLayoutEffect, useRef, useState } from "react";

/** A function that keeps its identity and always runs the newest `fn`. */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => { latest.current = fn; });
  const [stable] = useState(() => (...args: A) => latest.current(...args));
  return stable;
}
