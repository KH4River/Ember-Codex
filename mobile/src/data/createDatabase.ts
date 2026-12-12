import { createDatabaseApi } from '../../../shared/api/createDatabaseApi';
import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { scheduleDatabaseCalls } from '../../../shared/api/scheduleDatabaseCalls';
import type { DatabasePort } from '../../../shared/db/DatabasePort';
import { openDatabase } from '../../../shared/db/openDatabase';
import type { Locale } from '../../../shared/i18n/messages';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';
import { ensureSrdContent } from '../../../shared/srd/ensureSrdContent';

export function createDatabase(
  port: DatabasePort,
  locale: Locale
): {
  api: DatabaseApi;
  boot(onProgress?: ImportProgressHandler): Promise<void>;
} {
  let booting: Promise<void> | undefined;

  async function seed(onProgress?: ImportProgressHandler): Promise<void> {
    await openDatabase(port);
    await ensureSrdContent(port, locale, onProgress);
  }

  function boot(onProgress?: ImportProgressHandler): Promise<void> {
    booting ??= seed(onProgress).catch((error: unknown) => {
      booting = undefined;
      throw error;
    });
    return booting;
  }

  const api = scheduleDatabaseCalls(
    createDatabaseApi(async () => {
      await boot();
      return port;
    })
  );

  return { api, boot };
}
