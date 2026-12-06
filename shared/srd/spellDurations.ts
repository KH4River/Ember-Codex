import { durationRoundsFromProse } from '../characters/combat';
import type { DatabasePort } from '../db/DatabasePort';
import {
  setSpellDurationRounds,
  spellsMissingDurationRounds,
} from '../db/repositories/spells';

/** Rounds for every spell that has none yet. 060 can add the column but not
 *  fill it: a migration is SQL and the count comes from prose the pack prints.
 *  This is the one-time pass, not a re-import: it covers every installed pack,
 *  and a duration it cannot read stays NULL on purpose. */
export async function backfillSpellDurations(port: DatabasePort): Promise<void> {
  for (const row of await spellsMissingDurationRounds(port)) {
    const rounds = durationRoundsFromProse(row.duration);
    if (rounds === null) continue;
    await setSpellDurationRounds(port, row.id, rounds);
  }
}
