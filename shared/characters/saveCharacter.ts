import {
  clearCharacterRows,
  findCharacterId,
  writeCharacterRoot,
  writeCharacterRows,
} from '../db/repositories/characters';
import type { DatabasePort } from '../db/DatabasePort';
import type { Character } from '../models/Character';
import { resolveCharacter, type ResolvedCharacter } from './resolveCharacter';

/** Writes one character inside one transaction: nineteen tables, so a partial
 *  character is worse than none. The caller has already validated the file. */

export type CharacterWriteMode = 'replace' | 'keep-both';

export interface WriteCharacterOptions {
  /** Replace updates the file's uuid in place. Keep-both writes a fresh v4
   *  uuid and leaves the stored character untouched. Omit to write the file's
   *  own uuid, which is what saving a new character does. */
  mode?: CharacterWriteMode;
}

export async function saveCharacter(
  port: DatabasePort,
  character: Character,
  options: WriteCharacterOptions = {},
): Promise<string> {
  const { resolved } = await resolveCharacter(port, character);
  return writeResolvedCharacter(port, character, resolved, options);
}

/** The transaction itself, for callers that resolved references already and
 *  must not do the lookups twice. */
export async function writeResolvedCharacter(
  port: DatabasePort,
  character: Character,
  resolved: ResolvedCharacter,
  options: WriteCharacterOptions = {},
): Promise<string> {
  const uuid = options.mode === 'keep-both' ? await freshUuid(port) : character.uuid;
  const toWrite: Character = { ...character, uuid };
  const existing = await findCharacterId(port, uuid);

  await port.exec('BEGIN');
  try {
    const characterId = await writeCharacterRoot(port, toWrite, resolved, existing);
    await clearCharacterRows(port, characterId);
    await writeCharacterRows(port, characterId, toWrite, resolved);
    await port.exec('COMMIT');
    return uuid;
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}

async function freshUuid(port: DatabasePort): Promise<string> {
  for (;;) {
    const uuid = crypto.randomUUID();
    if ((await findCharacterId(port, uuid)) === undefined) return uuid;
  }
}
