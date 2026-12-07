import type { DatabasePort } from '../DatabasePort';

export interface SpellDurationRow {
  id: number;
  duration: string;
}

/** The spells written before duration_rounds existed, or by a pack whose prose
 *  the parser cannot read. The boot repair fills the countable ones; the rest
 *  stay NULL, which is how the tracker spells "never ticks". */
export async function spellsMissingDurationRounds(
  port: DatabasePort,
): Promise<SpellDurationRow[]> {
  return port.all<SpellDurationRow>(
    'SELECT id, duration FROM spell WHERE duration_rounds IS NULL',
  );
}

export async function setSpellDurationRounds(
  port: DatabasePort,
  id: number,
  rounds: number,
): Promise<void> {
  await port.run('UPDATE spell SET duration_rounds = ? WHERE id = ?', [rounds, id]);
}
