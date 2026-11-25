import type { DatabasePort } from '../db/DatabasePort';
import { getCharacterSummary } from '../db/repositories/characters';
import type { Character, CharacterSummary } from '../models/Character';
import { CharacterValidationError } from './errors';
import { writeResolvedCharacter, type CharacterWriteMode } from './saveCharacter';
import { resolveCharacter } from './resolveCharacter';
import { validateCharacterStructure } from './validateCharacter';

/** Text is the entry point every caller shares: the list page, and any
 *  extractor that emits a character file. Choosing replace or keep-both is the
 *  only decision it leaves open, and it never guesses. */

export interface CharacterImportTextOptions {
  /** Omit to have a stored uuid reported as `needs-mode`; writing itself
   *  defaults to replace when a mode is supplied. */
  mode?: CharacterWriteMode;
}

export type CharacterImportOutcome =
  | { status: 'imported'; character: Character; uuid: string }
  | { status: 'needs-mode'; contents: string; character: Character; installed: CharacterSummary };

export async function importCharacterText(
  port: DatabasePort,
  contents: string,
  options: CharacterImportTextOptions = {},
): Promise<CharacterImportOutcome> {
  const character = parseCharacter(contents);

  // References first: a missing pack is a blocker even when the uuid also
  // collides, because installing the pack comes before choosing a mode.
  const resolved = await resolveCharacter(port, character);

  if (options.mode === undefined) {
    const installed = await getCharacterSummary(port, character.uuid);
    if (installed !== undefined) {
      return { status: 'needs-mode', contents, character, installed };
    }
  }

  const uuid = await writeResolvedCharacter(port, character, resolved, {
    mode: options.mode ?? 'replace',
  });
  return { status: 'imported', character: { ...character, uuid }, uuid };
}

function parseCharacter(contents: string): Character {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    throw new CharacterValidationError([
      `a character file must be valid JSON: ${describeError(error)}`,
    ]);
  }
  return validateCharacterStructure(input);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
