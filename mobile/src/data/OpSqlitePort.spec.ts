import { runMigrations } from '../../../shared/db/migrate';
import { MIGRATIONS } from '../../../shared/db/migrations.generated';
import { ensureSrdContent } from '../../../shared/srd/ensureSrdContent';
import { nodeConnection } from '../testing/node-connection';
import { OpSqlitePort } from './OpSqlitePort';

const memoryPort = () => new OpSqlitePort(() => nodeConnection());

describe('OpSqlitePort', () => {
  it('migrates and seeds the bundled content', async () => {
    const port = memoryPort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);

    const row = await port.get<{ spells: number }>('SELECT COUNT(*) AS spells FROM spell');
    expect(row?.spells).toBeGreaterThan(0);
    await port.close();
  });

  it('enables foreign keys', async () => {
    const port = memoryPort();
    await port.open();
    expect(await port.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
    await port.close();
  });

  it('keeps a failing batch inside the open transaction', async () => {
    const port = memoryPort();
    await port.open();
    await port.exec('CREATE TABLE t (id INTEGER PRIMARY KEY);');

    await port.exec('BEGIN');
    await expect(
      port.runMany([
        { sql: 'INSERT INTO t (id) VALUES (?)', params: [1] },
        { sql: 'INSERT INTO t (id) VALUES (?)', params: [1] },
      ])
    ).rejects.toThrow();
    await port.exec('ROLLBACK');

    expect(await port.all('SELECT * FROM t')).toEqual([]);
    await port.close();
  });

  it('connects once however often it is opened', async () => {
    let connections = 0;
    const port = new OpSqlitePort(() => {
      connections++;
      return nodeConnection();
    });
    await port.open();
    await port.open();
    expect(connections).toBe(1);
    await port.close();
  });

  it('rejects a call made before open', async () => {
    await expect(memoryPort().all('SELECT 1')).rejects.toThrow('The database is not open.');
  });
});
