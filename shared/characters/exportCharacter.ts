import type { DatabasePort } from '../db/DatabasePort';
import { loadCharacter } from '../db/repositories/characters';
import type { Locale } from '../i18n/messages';
import { serverTranslator } from '../i18n/server';
import type { Character } from '../models/Character';

/** The character file. It is deliberately not a pack: a character names the
 *  packs it uses, and a file that carried their content would duplicate it. */

export interface CharacterFile {
  format: 'ember-codex.character';
  formatVersion: 1;
  character: Character;
}

export async function exportCharacter(
  port: DatabasePort,
  uuid: string,
  locale: Locale = 'en',
): Promise<string> {
  const character = await loadCharacter(port, uuid);
  if (character === undefined) {
    throw new Error(
      serverTranslator(locale)({ key: 'character.unknown', values: { uuid } }),
    );
  }
  const file: CharacterFile = {
    format: 'ember-codex.character',
    formatVersion: 1,
    character,
  };
  return JSON.stringify(file, null, 2);
}
