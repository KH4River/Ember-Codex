import type { DatabasePort, DatabaseStatement } from '../db/DatabasePort';
import { MIGRATIONS } from '../db/migrations.generated';
import { serverTranslator } from '../i18n/server';
import { runMigrations } from '../db/migrate';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { SRD_SQL, packFixture } from '../testing/pack-fixture';

import { exportPack } from './exportPack';
import { importPack, type ImportProgress } from './importPack';

/** A port that records the batches the importer hands it. It is otherwise the
 *  same in-memory database. */
class RecordingBatchPort implements DatabasePort {
  readonly batches: number[] = [];
  readonly statements: string[] = [];
  readonly values: unknown[] = [];

  constructor(private readonly port: DatabasePort) {}

  open(): Promise<void> {
    return this.port.open();
  }
  exec(sql: string): Promise<void> {
    return this.port.exec(sql);
  }
  run(sql: string, params?: readonly unknown[]): Promise<void> {
    return this.port.run(sql, params);
  }
  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    this.batches.push(statements.length);
    this.statements.push(...statements.map((statement) => statement.sql));
    this.values.push(...statements.flatMap((statement) => statement.params ?? []));
    await this.port.runMany(statements);
  }
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    return this.port.all<T>(sql, params);
  }
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
    return this.port.get<T>(sql, params);
  }
  close(): Promise<void> {
    return this.port.close();
  }
}

/** The old shape: every statement its own call. */
class OneByOnePort implements DatabasePort {
  constructor(private readonly port: DatabasePort) {}

  open(): Promise<void> {
    return this.port.open();
  }
  exec(sql: string): Promise<void> {
    return this.port.exec(sql);
  }
  run(sql: string, params?: readonly unknown[]): Promise<void> {
    return this.port.run(sql, params);
  }
  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    for (const statement of statements) {
      await this.port.run(statement.sql, statement.params);
    }
  }
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    return this.port.all<T>(sql, params);
  }
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
    return this.port.get<T>(sql, params);
  }
  close(): Promise<void> {
    return this.port.close();
  }
}

async function openPort(): Promise<NodeSqlitePort> {
  const port = new NodeSqlitePort();
  await port.open();
  await runMigrations(port, MIGRATIONS);
  await port.exec(SRD_SQL);
  return port;
}

async function tableCounts(port: DatabasePort): Promise<Record<string, number>> {
  const tables = await port.all<{ name: string }>(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
      ORDER BY name`,
  );
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const row = await port.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table.name}"`);
    counts[table.name] = row?.n ?? 0;
  }
  return counts;
}

describe('batched pack import', () => {
  it('carries the fixture in batches and still round-trips the file', async () => {
    const port = await openPort();
    const recording = new RecordingBatchPort(port);

    await importPack(recording, packFixture);

    expect(recording.batches.length).toBeGreaterThan(0);
    expect(recording.batches.reduce((total, size) => total + size, 0)).toBeGreaterThan(20);
    const exported = JSON.parse(await exportPack(port, 'my-homebrew'));
    expect(exported).toEqual(packFixture);

    await port.close();
  });

  it('deletes child rows only when it replaces an installed pack', async () => {
    const port = await openPort();
    const fresh = new RecordingBatchPort(port);
    const replacing = new RecordingBatchPort(port);

    await importPack(fresh, packFixture);
    await importPack(replacing, packFixture);

    const isDelete = (sql: string) => /^\s*DELETE\b/i.test(sql);
    expect(fresh.statements.filter(isDelete)).toEqual([]);
    expect(replacing.statements.some(isDelete)).toBe(true);

    await port.close();
  });

  it('binds no booleans, which Node 22 refuses', async () => {
    const port = await openPort();
    const recording = new RecordingBatchPort(port);

    await importPack(recording, packFixture);

    expect(recording.values.filter((value) => typeof value === 'boolean')).toEqual([]);

    await port.close();
  });

  it('reports the rows it wrote and where they went', async () => {
    const port = await openPort();
    const recording = new RecordingBatchPort(port);

    const result = await importPack(recording, packFixture);

    const applied = recording.batches.reduce((total, size) => total + size, 0);
    expect(result.rowsWritten).toBe(applied);
    const inserted = new Map(
      result.counts.map((count) => [count.table, count.inserted]),
    );
    expect(inserted.get('species')).toBe(packFixture.species?.length ?? 0);
    expect(inserted.get('spell')).toBe(packFixture.spells?.length ?? 0);
    expect(inserted.get('item')).toBe(packFixture.items?.length ?? 0);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);

    await port.close();
  });

  it('reports progress that only moves forward', async () => {
    const port = await openPort();
    const frames: ImportProgress[] = [];

    await importPack(port, packFixture, {}, (progress) => frames.push(progress));

    expect(frames.length).toBeGreaterThan(1);
    expect(frames[0].percent).toBe(0);
    expect(frames[frames.length - 1]).toMatchObject({ phase: 'Done', percent: 100 });
    for (let index = 1; index < frames.length; index += 1) {
      expect(frames[index].percent).toBeGreaterThanOrEqual(frames[index - 1].percent);
      expect(frames[index].rowsWritten).toBeGreaterThanOrEqual(
        frames[index - 1].rowsWritten,
      );
    }

    await port.close();
  });

  it('names the last step in the request language', async () => {
    const port = await openPort();
    const frames: ImportProgress[] = [];
    const spanish = serverTranslator('es');

    await importPack(port, packFixture, {}, (progress) => frames.push(progress), spanish);

    expect(frames[frames.length - 1]).toMatchObject({ phase: 'Listo', percent: 100 });

    await port.close();
  });

  it('does not report a full bar until the import commits', async () => {
    const port = await openPort();
    const frames: ImportProgress[] = [];

    await importPack(port, packFixture, {}, (progress) => frames.push(progress));

    const early = frames.slice(0, -1).filter((frame) => frame.percent === 100);
    expect(early).toEqual([]);

    await port.close();
  });

  it('writes the same rows whether the host batches or runs one statement at a time', async () => {
    const batched = await openPort();
    const oneByOne = await openPort();

    await importPack(new RecordingBatchPort(batched), packFixture);
    await importPack(new OneByOnePort(oneByOne), packFixture);

    expect(await tableCounts(batched)).toEqual(await tableCounts(oneByOne));
    expect(JSON.parse(await exportPack(batched, 'my-homebrew'))).toEqual(
      JSON.parse(await exportPack(oneByOne, 'my-homebrew')),
    );

    await batched.close();
    await oneByOne.close();
  });
});
