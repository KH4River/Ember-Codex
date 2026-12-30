/** Points per millisecond from which a short drag counts as a flick. */
const FLICK = 0.5;

/** The page a release turns to: 1 forward, -1 back, 0 stays. */
export function swipeStep(dx: number, vx: number, width: number): -1 | 0 | 1 {
  const far = Math.abs(dx) > width / 4;
  const flicked = Math.abs(vx) > FLICK && vx * dx > 0;
  if (!far && !flicked) return 0;
  if (dx > 0) return -1;
  return 1;
}
