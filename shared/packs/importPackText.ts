import type { DatabasePort } from '../db/DatabasePort';
import { getPack } from '../db/repositories/sources';
import { isLocale, type Locale } from '../i18n/messages';
import { serverTranslator } from '../i18n/server';
import type { PackFile } from '../models/ContentPack';
import type { PackSummary } from '../models/PackSummary';
import type { Translate } from './diagnostics';
import {
  importPack,
  type ImportMode,
  type ImportProgressHandler,
  type ImportResult,
} from './importPack';
import { PackValidationError, validateStructure, type PackStructureResult } from './validatePack';

/** Text is the entry point every caller shares: the pages, and any extractor
 *  that emits a pack file. Choosing replace or keep-both is the only decision
 *  it leaves open, and it never guesses. */

export interface ImportTextOptions {
  /** Omit to have an installed key reported as `needs-mode`; `importPack`
   *  itself defaults to `replace`. */
  mode?: ImportMode;
  newSlug?: string;
  /** The catalogue the returned diagnostics speak. */
  locale?: Locale;
}

export type PackImportOutcome =
  | { status: 'imported'; file: PackFile; result: ImportResult }
  | { status: 'needs-mode'; contents: string; file: PackFile; installed: PackSummary };

export async function importPackText(
  port: DatabasePort,
  contents: string,
  options: ImportTextOptions = {},
  onProgress?: ImportProgressHandler,
): Promise<PackImportOutcome> {
  let locale: Locale = 'en';
  if (isLocale(options.locale)) locale = options.locale;
  const t = serverTranslator(locale);
  const { file } = parsePack(contents, t);

  if (options.mode === undefined) {
    const installed = await getPack(port, file.source.key);
    if (installed !== undefined) {
      return { status: 'needs-mode', contents, file, installed };
    }
  }

  const result = await importPack(port, file, options, onProgress, t);
  return { status: 'imported', file, result };
}

function parsePack(contents: string, t: Translate): PackStructureResult {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    throw new PackValidationError([
      t({ key: 'pack.structure.badJson', values: { detail: describeError(error) } }),
    ]);
  }
  return validateStructure(input, t);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
