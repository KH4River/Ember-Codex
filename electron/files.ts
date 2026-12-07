import { readFileSync, statSync, writeFileSync } from 'node:fs';

import type { Locale } from '../shared/i18n/messages';
import { serverTranslator } from '../shared/i18n/server';

/** The guard is a wrong-file guard, not a rule: any real pack or character
 *  file is far below it. */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;

export function assertJsonSize(bytes: number, locale: Locale = 'en'): void {
  if (bytes > MAX_JSON_BYTES) {
    throw new RangeError(
      serverTranslator(locale)({
        key: 'error.jsonTooLarge',
        values: { max: MAX_JSON_BYTES, size: bytes },
      }),
    );
  }
}

export function readJsonFile(path: string, locale: Locale = 'en'): string {
  assertJsonSize(statSync(path).size, locale);
  const contents = readFileSync(path, 'utf8');
  assertJsonSize(Buffer.byteLength(contents, 'utf8'), locale);
  return contents;
}

export function writeJsonFile(
  path: string,
  contents: string,
  locale: Locale = 'en',
): void {
  assertJsonSize(Buffer.byteLength(contents, 'utf8'), locale);
  writeFileSync(path, contents, 'utf8');
}
