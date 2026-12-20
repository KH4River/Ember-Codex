import type { MessageRef } from '../i18n/messages';
import type { CharacterRollLogEntry } from '../models/Character';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { rollLogIsFresh } from './rollLog';

const LOG_ROWS = 200;

/** A row written at `now`, worded now and keyed so a later locale can reword it. */
export function logMessage(
  message: MessageRef,
  kind: CharacterRollLogEntry['kind'],
  t: Translate,
  now: () => number,
): CharacterRollLogEntry {
  return {
    id: 0,
    createdAt: new Date(now()).toISOString(),
    label: t(message),
    messageKey: message.key,
    values: message.values ?? null,
    kind,
    formula: null,
    total: null,
    detail: null,
    detailKey: null,
    seed: null,
    sourceName: null,
  };
}

/** Rows older than the session window drop out; the last 200 stay. */
export function appendLogs(
  log: readonly CharacterRollLogEntry[],
  entries: readonly CharacterRollLogEntry[],
  now: () => number,
): CharacterRollLogEntry[] {
  const current = now();
  return [...log.filter((entry) => rollLogIsFresh(entry, current)), ...entries].slice(-LOG_ROWS);
}

/** The app's lookup of a stored key; null when the build has no such message. */
export type StoredText = (
  key: string,
  values: Record<string, string | number> | null,
) => string | null;

export function logTime(entry: CharacterRollLogEntry): string {
  const date = new Date(entry.createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** A stored message wins; a row written before 027, or one whose key this
 *  build no longer has, shows the words it was written with. */
export function logLabel(entry: CharacterRollLogEntry, stored: StoredText): string {
  if (entry.messageKey === null) return entry.label;
  return stored(entry.messageKey, entry.values) ?? entry.label;
}

export function logDetail(entry: CharacterRollLogEntry, stored: StoredText): string | null {
  if (entry.detailKey !== null) {
    const rendered = stored(entry.detailKey, null);
    if (rendered !== null) return rendered;
  }
  return entry.detail;
}

/** Clearing is authoritative: the empty list is saved over the stored rows. */
export function clearLog(sheet: SheetData): SheetData {
  return { ...sheet, rollLog: [] };
}
