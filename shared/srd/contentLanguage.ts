import type { DatabasePort } from '../db/DatabasePort';
import { readSourceLocale, setSourceLocale } from '../db/repositories/sources';
import { isLocale, type Locale } from '../i18n/messages';
import { serverTranslator } from '../i18n/server';
import type { Translate } from '../packs/diagnostics';
import { importPack, type ImportProgressHandler } from '../packs/importPack';

import { SRD_PACK_ES_JSON } from './srdPackEs';
import { SRD_PACK_JSON } from './srdPack';
import { STARTER_PACK_ES_JSON } from './starterPackEs';
import { STARTER_PACK_JSON, STARTER_PACK_KEY } from './starterPack';

/**
 * The bundled packs in the language the player chose. The Spanish edition is
 * generated from the English one, so the source key and every slug match and
 * replacing one with the other keeps every character reference. `source.locale`
 * is the edition the installed pack declares, which is what a boot compares; a
 * translation file edits rows in place and leaves it alone.
 */

const SRD_KEY = 'srd-5.2.1';

export type ContentLanguageResult =
  | { status: 'switched'; locale: Locale }
  | { status: 'unchanged'; locale: Locale };

export async function applyContentLanguage(
  port: DatabasePort,
  locale: Locale,
  onProgress?: ImportProgressHandler,
  t?: Translate,
): Promise<ContentLanguageResult> {
  const wanted: Locale = isLocale(locale) ? locale : 'en';
  const translate = t ?? serverTranslator(wanted);
  const installedSrd = await readSourceLocale(port, SRD_KEY);
  const installedStarter = await readSourceLocale(port, STARTER_PACK_KEY);
  if (installedSrd === wanted && installedStarter === wanted) {
    return { status: 'unchanged', locale: wanted };
  }

  if (wanted === 'es') {
    await importPack(
      port,
      JSON.parse(SRD_PACK_ES_JSON),
      { mode: 'replace' },
      onProgress,
      translate,
    );
    await importPack(
      port,
      JSON.parse(STARTER_PACK_ES_JSON),
      { mode: 'replace' },
      onProgress,
      translate,
    );
  } else {
    await importPack(
      port,
      JSON.parse(SRD_PACK_JSON),
      { mode: 'replace' },
      onProgress,
      translate,
    );
    await importPack(
      port,
      JSON.parse(STARTER_PACK_JSON),
      { mode: 'replace' },
      onProgress,
      translate,
    );
  }
  await setSourceLocale(port, SRD_KEY, wanted);
  await setSourceLocale(port, STARTER_PACK_KEY, wanted);
  return { status: 'switched', locale: wanted };
}
