/**
 * Where a dragged module lands on a row of DIN rail (#440): pure numbers, so
 * the same rule serves finger, mouse and tests.
 */

/**
 * The first module width a module of `width` would take when the pointer is
 * at `x` over a rail from `left` that is `railWidth` wide and holds `modules`
 * widths. `grab` is how many widths from its left edge the module was taken.
 * Clamped to the rail, so a module dragged past the end sits at the end.
 */
export function slotAt(
  x: number,
  left: number,
  railWidth: number,
  modules: number,
  width: number,
  grab = 0,
): number {
  if (railWidth <= 0 || modules <= 0) return 0;
  const cell = railWidth / modules;
  const under = Math.floor((x - left) / cell);
  return Math.max(0, Math.min(modules - width, under - grab));
}

/** How many widths from its left edge a module of `width` was taken at `x`. */
export function grabOffset(x: number, left: number, moduleWidth: number, width: number): number {
  if (moduleWidth <= 0 || width <= 1) return 0;
  return Math.max(0, Math.min(width - 1, Math.floor(((x - left) / moduleWidth) * width)));
}

/** A finger or mouse counts as dragging once it moved this far, in CSS pixels. */
export const DRAG_START = 6;

export function movedEnough(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_START;
}
