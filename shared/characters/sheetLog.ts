import type { MessageRef } from '../i18n/messages';
import type { CharacterRollLogEntry } from '../models/Character';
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
