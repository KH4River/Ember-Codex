/** What a press gives back: the new value, why it was refused, or null when
 *  nothing changes. */
export type StepResult<T> = { change: T } | { warning: string } | null;

/** Carries out what a press gave back: a refusal is shown, a change clears it. */
export function applyStep<T>(
  result: StepResult<T>,
  warn: (warning: string | null) => void,
  change: (next: T) => void
): void {
  if (result === null) return;
  if ('warning' in result) {
    warn(result.warning);
    return;
  }
  warn(null);
  change(result.change);
}
