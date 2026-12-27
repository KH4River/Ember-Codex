import { createDatabaseApi } from '../../../shared/api/createDatabaseApi';
import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { scheduleDatabaseCalls } from '../../../shared/api/scheduleDatabaseCalls';
import type { DatabasePort } from '../../../shared/db/DatabasePort';
import { readSettings } from '../../../shared/db/repositories/settings';
import { openDatabase, openReader, enableWriteAheadLog } from '../../../shared/db/openDatabase';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';
import type { Locale } from '../../../shared/i18n/messages';
import { preferredLocale } from '../../../shared/i18n/preferredLocale';
import { ensureSrdContent, isUnseeded } from '../../../shared/srd/ensureSrdContent';

/** Three connections to one database file. */
export interface Ports {
  writer: DatabasePort;
  reader: DatabasePort;
  bulk: DatabasePort;
}

export function createDatabase(
  { writer, reader, bulk }: Ports,
  languages: readonly string[] = []
): {
  api: DatabaseApi;
  boot(onProgress?: ImportProgressHandler, onLocale?: (locale: Locale) => void): Promise<void>;
} {
  let booting: Promise<void> | undefined;

  // The readers open last, so they never see a half-migrated schema.
  async function seed(
    onProgress?: ImportProgressHandler,
    onLocale?: (locale: Locale) => void
  ): Promise<void> {
    await enableWriteAheadLog(writer);
    await openDatabase(writer);
    // A first launch follows the device; later ones keep the stored language.
    let locale: Locale | undefined;
    if (await isUnseeded(writer)) locale = preferredLocale(languages);
    // Whoever reports the seed words it in the language the app will use.
    onLocale?.(locale ?? (await readSettings(writer)).uiLocale);
    await ensureSrdContent(writer, locale, onProgress);
    await openReader(reader);
    await openReader(bulk);
  }

  function boot(
    onProgress?: ImportProgressHandler,
    onLocale?: (locale: Locale) => void
  ): Promise<void> {
    booting ??= seed(onProgress, onLocale).catch((error: unknown) => {
      booting = undefined;
      throw error;
    });
    return booting;
  }

  const booted = (port: DatabasePort) => async () => {
    await boot();
    return port;
  };

  const api = scheduleDatabaseCalls(
    createDatabaseApi(booted(writer), booted(reader), booted(bulk)),
    { separateConnections: true }
  );

  return { api, boot };
}
