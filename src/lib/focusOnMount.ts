/** A ref for a field that takes the focus when it appears. Its identity never
 *  changes, so React doesn't call it again, and steal the focus, on each render. */
export const focusOnMount = (el: HTMLElement | null) => { el?.focus(); };
