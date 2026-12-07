import type { CharacterImportResult } from '../api/DatabaseApi';
import type { DatabasePort } from '../db/DatabasePort';
import { CharacterImportError, CharacterValidationError } from './errors';
import {
  importCharacterText,
  type CharacterImportTextOptions,
} from './importCharacterText';

/** The importer refuses by throwing two classes. The IPC boundary cannot
 *  preserve either, so both are mapped to the result the renderer renders. */
export async function importCharacterResult(
  port: DatabasePort,
  contents: string,
  options: CharacterImportTextOptions = {},
): Promise<CharacterImportResult> {
  try {
    return { status: 'ok', outcome: await importCharacterText(port, contents, options) };
  } catch (error) {
    if (error instanceof CharacterValidationError) {
      return { status: 'invalid', problems: error.problems };
    }
    if (error instanceof CharacterImportError) {
      return { status: 'blocked', blockers: error.blockers };
    }
    throw error;
  }
}
