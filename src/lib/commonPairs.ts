/** Latin pairs that usually want kerning, most noticeable first (SMO-536). */
export const COMMON_PAIRS: readonly (readonly [string, string])[] = [
  ["A", "V"], ["T", "o"], ["L", "T"], ["V", "A"], ["T", "a"], ["A", "T"], ["T", "e"], ["L", "V"],
  ["Y", "o"], ["W", "a"], ["A", "W"], ["A", "Y"], ["T", "A"], ["Y", "A"], ["W", "A"], ["F", "A"],
  ["P", "A"], ["V", "a"], ["V", "o"], ["V", "e"], ["W", "o"], ["W", "e"], ["Y", "a"], ["Y", "e"],
  ["T", "u"], ["T", "r"], ["L", "W"], ["L", "Y"], ["r", "o"], ["r", "period"], ["T", "period"],
  ["V", "period"], ["Y", "period"], ["A", "v"], ["L", "y"],
];
