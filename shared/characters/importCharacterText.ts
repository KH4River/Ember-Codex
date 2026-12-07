import type { DatabasePort } from '../db/DatabasePort';
import { getCharacterSummary } from '../db/repositories/characters';
import { EN } from '../i18n/en';
import {
  isLocale,
  translate,
  type Locale,
  type MessageRef,
} from '../i18n/messages';
import { serverTranslator } from '../i18n/server';
import type { Character, CharacterSummary } from '../models/Character';
import { CharacterValidationError } from './errors';
import { writeResolvedCharacter, type CharacterWriteMode } from './saveCharacter';
import { resolveCharacter } from './resolveCharacter';
import { validateCharacterStructure, type CharacterStructureResult } from './validateCharacter';

/** Text is the entry point every caller shares: the list page, and any
 *  extractor that emits a character file. Choosing replace or keep-both is the
 *  only decision it leaves open, and it never guesses. */

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

export interface CharacterImportTextOptions {
  /** Omit to have a stored uuid reported as `needs-mode`; writing itself
   *  defaults to replace when a mode is supplied. */
  mode?: CharacterWriteMode;
  /** The catalogue the returned warnings speak. */
  locale?: Locale;
}

export type CharacterImportOutcome =
  | {
      status: 'imported';
      character: Character;
      uuid: string;
      warnings: string[];
    }
  | {
      status: 'needs-mode';
      contents: string;
      character: Character;
      installed: CharacterSummary;
      warnings: string[];
    };

export async function importCharacterText(
  port: DatabasePort,
  contents: string,
  options: CharacterImportTextOptions = {},
): Promise<CharacterImportOutcome> {
  let locale: Locale = 'en';
  if (isLocale(options.locale)) locale = options.locale;
  const t = serverTranslator(locale);
  const { character, warnings: structureWarnings } = parseCharacter(contents, t);

  // References first: a missing pack is a blocker even when the uuid also
  // collides, because installing the pack comes before choosing a mode.
  const { resolved, warnings: referenceWarnings } = await resolveCharacter(
    port,
    character,
    t,
  );
  const warnings = [...structureWarnings, ...referenceWarnings];

  if (options.mode === undefined) {
    const installed = await getCharacterSummary(port, character.uuid);
    if (installed !== undefined) {
      return { status: 'needs-mode', contents, character, installed, warnings };
    }
  }

  const uuid = await writeResolvedCharacter(port, character, resolved, {
    mode: options.mode ?? 'replace',
  });
  return { status: 'imported', character: { ...character, uuid }, uuid, warnings };
}

function parseCharacter(
  contents: string,
  t: Translate = defaultTranslate,
): CharacterStructureResult {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    throw new CharacterValidationError([
      t({
        key: 'problem.import.invalidJson',
        values: { detail: describeError(error) },
      }),
    ]);
  }
  return validateCharacterStructure(input, t);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
