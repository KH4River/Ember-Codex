/** What a press gives back: the new value, why it was refused, or null when
 *  nothing changes. */
export type StepResult<T> = { change: T } | { warning: string } | null;
