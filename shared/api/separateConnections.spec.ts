import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DatabasePort } from '../db/DatabasePort';
import { openDatabase, openReader, enableWriteAheadLog } from '../db/openDatabase';
import { characterFixture } from '../testing/character-fixture';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';
import { createDatabaseApi } from './createDatabaseApi';
import type { DatabaseApi } from './DatabaseApi';

async function seed(port: NodeSqlitePort, api: DatabaseApi): Promise<void> {
  await openDatabase(port);
  await port.exec(SRD_SQL);
  await api.importPack(JSON.stringify(packFixture));
  await api.saveCharacter(characterFixture);
}

describe('a connection that only reads', () => {
  const port = new NodeSqlitePort();
  const api = createDatabaseApi(async () => port);

  beforeAll(async () => {
    await seed(port, api);
    await port.run(
      `INSERT INTO character_roll_log (character_id, created_at, label, kind)
       SELECT id, '2000-01-01T00:00:00Z', 'Old roll', 'check' FROM player_character`
    );
    await port.run('PRAGMA query_only = ON');
  });

  afterAll(() => port.close());

  it('serves every read', async () => {
    const uuid = characterFixture.uuid;
    const classRef = (await api.listClasses())[0].ref;
    const speciesRef = (await api.listOrigins()).species[0].ref;

    await api.listAbilities();
    await api.getSettings();
    await api.listPacks();
    await api.listCharacters();
    await api.loadCharacter(uuid);
    await api.listItemFormOptions();
    await api.listPackEntries();
    await api.loadPackEntry('class', classRef, true);
    await api.listAuthoringOptions();
    await api.listCreationContent();
    await api.listPremades();
    await api.listClassOptions(classRef);
    await api.getSpeciesDetail(speciesRef);
    await api.sqliteVersion();

    expect((await api.loadSheet(uuid))?.rollLog).toEqual([]);
  });
});

/** The port, with one method of it replaced. */
function intercepting(port: DatabasePort, overrides: Partial<DatabasePort>): DatabasePort {
  return {
    open: () => port.open(),
    close: () => port.close(),
    exec: (sql) => port.exec(sql),
    run: (sql, params) => port.run(sql, params),
    runMany: (statements) => port.runMany(statements),
    all: (sql, params) => port.all(sql, params),
    get: (sql, params) => port.get(sql, params),
    ...overrides,
  };
}

describe('separate connections', () => {
  const LATE = {
    ...characterFixture,
    uuid: '00000000-0000-4000-8000-000000000001',
    name: 'Latecomer',
  };
  let directory: string;
  let writer: NodeSqlitePort;
  let reader: NodeSqlitePort;
  let bulk: NodeSqlitePort;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'ember-ports-'));
    const path = join(directory, 'ports.db');
    writer = new NodeSqlitePort(path);
    reader = new NodeSqlitePort(path);
    bulk = new NodeSqlitePort(path);
    await enableWriteAheadLog(writer);
    await seed(
      writer,
      createDatabaseApi(async () => writer)
    );
    await openReader(reader);
    await openReader(bulk);
  });

  afterEach(async () => {
    await Promise.all([writer.close(), reader.close(), bulk.close()]);
    rmSync(directory, { recursive: true, force: true });
  });

  const apiOver = (bulkPort: DatabasePort) =>
    createDatabaseApi(
      async () => writer,
      async () => reader,
      async () => bulkPort
    );

  it('keeps a save made during an export out of the export', async () => {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    let reach: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => (reach = resolve));
    const api = apiOver(
      intercepting(bulk, {
        async all<T>(sql: string, params?: readonly unknown[]) {
          const rows = await bulk.all<T>(sql, params);
          reach();
          await released;
          return rows;
        },
      })
    );

    const exporting = api.exportBundle();
    await reached;
    await api.saveCharacter(LATE);
    expect(await api.loadCharacter(LATE.uuid)).not.toBeNull();
    release();

    expect(await exporting).not.toContain(LATE.name);
  });

  it('ends the export transaction when the export fails', async () => {
    let failures = 1;
    const api = apiOver(
      intercepting(bulk, {
        async all<T>(sql: string, params?: readonly unknown[]) {
          if (failures-- > 0) throw new Error('disk full');
          return bulk.all<T>(sql, params);
        },
      })
    );

    await expect(api.exportBundle()).rejects.toThrow('disk full');
    await expect(api.exportBundle()).resolves.toContain('ember-codex.bundle');
  });

  it('opens no transaction on a shared connection', async () => {
    const statements: string[] = [];
    const recording = intercepting(writer, {
      async exec(sql) {
        statements.push(sql);
        await writer.exec(sql);
      },
    });

    await createDatabaseApi(async () => recording).exportBundle();

    expect(statements.filter((sql) => sql.startsWith('BEGIN'))).toEqual([]);
  });
});
