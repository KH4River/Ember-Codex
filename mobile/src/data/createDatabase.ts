import { createDatabaseApi } from '../../../shared/api/createDatabaseApi';
import type { DatabaseApi } from '../../../shared/api/DatabaseApi';
import { scheduleDatabaseCalls } from '../../../shared/api/scheduleDatabaseCalls';
import type { DatabasePort } from '../../../shared/db/DatabasePort';
import { openDatabase, openReader, enableWriteAheadLog } from '../../../shared/db/openDatabase';
import type { ImportProgressHandler } from '../../../shared/packs/importPack';
import { ensureSrdContent } from '../../../shared/srd/ensureSrdContent';

/** Three connections to one database file. */
export interface Ports {
  writer: DatabasePort;
  reader: DatabasePort;
  bulk: DatabasePort;
}

export function createDatabase({ writer, reader, bulk }: Ports): {
  api: DatabaseApi;
  boot(onProgress?: ImportProgressHandler): Promise<void>;
} {
  let booting: Promise<void> | undefined;

  // The readers open last, so they never see a half-migrated schema.
  async function seed(onProgress?: ImportProgressHandler): Promise<void> {
    await enableWriteAheadLog(writer);
    await openDatabase(writer);
    // No language is passed, so the stored one is kept.
    await ensureSrdContent(writer, undefined, onProgress);
    await openReader(reader);
    await openReader(bulk);
  }

  function boot(onProgress?: ImportProgressHandler): Promise<void> {
    booting ??= seed(onProgress).catch((error: unknown) => {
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
