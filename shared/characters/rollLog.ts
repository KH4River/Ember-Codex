import type { CharacterRollLogEntry } from '../models/Character';

/** Roll history is session state, not a permanent record. Five hours covers a
 *  long table session without keeping last week's rolls in the sheet. */
export const ROLL_LOG_TTL_MS = 5 * 60 * 60 * 1000;

/** An unparseable timestamp is kept rather than hiding a row whose clock the
 *  writer could not read. */
export function rollLogIsFresh(
  entry: CharacterRollLogEntry,
  now: number = Date.now(),
): boolean {
  const created = Date.parse(entry.createdAt);
  if (Number.isNaN(created)) return true;
  return now - created < ROLL_LOG_TTL_MS;
}

/** The rows of the session window, newest first. */
export function recentLog(
  log: readonly CharacterRollLogEntry[],
  now: number,
): CharacterRollLogEntry[] {
  return log.filter((entry) => rollLogIsFresh(entry, now)).reverse();
}
