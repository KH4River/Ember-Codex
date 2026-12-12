import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DatabasePort } from '../../../shared/db/DatabasePort';
import type { ImportProgress } from '../../../shared/packs/importPack';
import { nodeConnection } from '../testing/node-connection';
import { createDatabase } from './createDatabase';
import { OpSqlitePort, type SqlConnection } from './OpSqlitePort';

const memoryPort = () => new OpSqlitePort(() => nodeConnection());

/** Fails the 20th write once, which lands inside the SRD import. */
function failingOnce(port: DatabasePort): DatabasePort {
  let writes = 0;
  const count = () => {
    writes++;
    if (writes === 20) {
      throw new Error('disk full');
    }
  };
  return {
    open: () => port.open(),
    exec: (sql) => port.exec(sql),
    all: (sql, params) => port.all(sql, params),
    get: (sql, params) => port.get(sql, params),
    close: () => port.close(),
    async run(sql, params) {
      count();
      await port.run(sql, params);
    },
    async runMany(statements) {
      count();
      await port.runMany(statements);
    },
  };
}

/** A connection that stops answering for good once `dies` says so, as a killed
 *  process does: no rollback of ours runs. */
function killable(connection: SqlConnection, dies: (sql: string) => boolean) {
  let died: () => void = () => undefined;
  const death = new Promise<void>((resolve) => {
    died = resolve;
  });
  let dead = false;
  const wrapped: SqlConnection = {
    async execute(sql, params) {
      if (dead || dies(sql)) {
        dead = true;
        died();
        return new Promise<never>(() => undefined);
      }
      return connection.execute(sql, params);
    },
    close: () => connection.close(),
  };
  return { wrapped, death };
}

async function contentCounts(port: DatabasePort) {
  return port.get(
    `SELECT (SELECT COUNT(*) FROM spell) AS spells,
            (SELECT COUNT(*) FROM class) AS classes,
            (SELECT COUNT(*) FROM premade) AS premades`
  );
}

describe('createDatabase', () => {
  it('boots to the bundled packs and finishes the progress bar', async () => {
    const database = createDatabase(memoryPort(), 'en');
    const frames: ImportProgress[] = [];

    await database.boot((progress) => frames.push(progress));

    const packs = await database.api.listPacks();
    expect(packs.map((pack) => pack.slug)).toEqual(
      expect.arrayContaining(['srd-5.2.1', 'ember-starters'])
    );
    expect(frames.at(-1)?.percent).toBe(100);
  });

  it('boots again after a failed boot', async () => {
    const cleanPort = memoryPort();
    await createDatabase(cleanPort, 'en').boot();
    const port = memoryPort();
    const database = createDatabase(failingOnce(port), 'en');

    await expect(database.boot()).rejects.toThrow('disk full');
    await database.boot();

    expect(await contentCounts(port)).toEqual(await contentCounts(cleanPort));
  });

  describe('killed during the first seed', () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), 'ember-boot-'));
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    const atStatement = (target: number) => {
      let seen = 0;
      return () => ++seen === target;
    };
    // The statement after the SRD rows commit: the content hash is not stored yet.
    const afterSrdImport = () => {
      let importing = false;
      let committed = false;
      return (sql: string) => {
        if (committed) {
          return true;
        }
        importing ||= sql.startsWith('INSERT INTO source');
        committed = importing && sql.startsWith('COMMIT');
        return false;
      };
    };

    it.each([
      ['inside the SRD import', () => atStatement(2000)],
      ['between the SRD rows and their hash', afterSrdImport],
    ])(
      'seeds to a complete database when killed %s',
      async (_label, dies) => {
        const path = join(directory, 'killed.db');
        const { wrapped, death } = killable(nodeConnection(path), dies());
        void createDatabase(new OpSqlitePort(() => wrapped), 'en').boot();
        await death;
        wrapped.close();

        const port = new OpSqlitePort(() => nodeConnection(path));
        await createDatabase(port, 'en').boot();
        const cleanPort = memoryPort();
        await createDatabase(cleanPort, 'en').boot();

        expect(await contentCounts(port)).toEqual(await contentCounts(cleanPort));
        await port.close();
      },
      30_000
    );
  });
});
