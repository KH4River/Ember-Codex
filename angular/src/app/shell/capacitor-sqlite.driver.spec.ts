import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapacitorSqliteDriver as Driver } from './capacitor-sqlite.driver';

const connection = vi.hoisted(() => ({
  open: vi.fn(),
  execute: vi.fn(),
  run: vi.fn(),
  executeSet: vi.fn(),
  query: vi.fn(),
  beginTransaction: vi.fn(),
  commitTransaction: vi.fn(),
  rollbackTransaction: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));

vi.mock('@capacitor-community/sqlite', () => ({
  CapacitorSQLite: {},
  SQLiteConnection: class {
    async checkConnectionsConsistency() {
      return { result: true };
    }
    async isConnection() {
      return { result: true };
    }
    async retrieveConnection() {
      return connection;
    }
    async closeConnection() {
      return;
    }
  },
}));

/**
 * The plugin wraps each statement in its own transaction and Android refuses
 * to nest one inside an explicit BEGIN, so the driver must turn that wrapping
 * off for the statement inside a port transaction.
 */
describe('CapacitorSqliteDriver transactions', () => {
  let driver: Driver;

  beforeEach(async () => {
    vi.clearAllMocks();
    // A spec that ran earlier in the same worker can leave the real
    // @capacitor/core in the registry, and then the driver refuses to open.
    // Re-import the driver after a reset so the mocks above are the ones it
    // sees.
    vi.resetModules();
    const module = await import('./capacitor-sqlite.driver');
    driver = new module.CapacitorSqliteDriver();
    await driver.open();
  });

  it('routes BEGIN and COMMIT to the plugin, and does not nest the statement', async () => {
    await driver.exec('BEGIN');
    await driver.run('INSERT INTO t VALUES (?)', [1]);
    await driver.exec('COMMIT');

    expect(connection.beginTransaction).toHaveBeenCalled();
    expect(connection.run).toHaveBeenCalledWith('INSERT INTO t VALUES (?)', [1], false);
    expect(connection.commitTransaction).toHaveBeenCalled();
  });

  it('routes ROLLBACK to the plugin', async () => {
    await driver.exec('BEGIN');
    await driver.exec('ROLLBACK');

    expect(connection.rollbackTransaction).toHaveBeenCalled();
  });

  it('leaves a statement outside a transaction to the plugin', async () => {
    await driver.run('DELETE FROM t');

    expect(connection.run).toHaveBeenCalledWith('DELETE FROM t', [], true);
  });

  it('carries a batch in one executeSet call inside the explicit transaction', async () => {
    await driver.exec('BEGIN');
    await driver.runMany([
      { sql: 'INSERT INTO t VALUES (?)', params: [1] },
      { sql: 'INSERT INTO t VALUES (?)', params: [2] },
    ]);
    await driver.exec('COMMIT');

    expect(connection.executeSet).toHaveBeenCalledTimes(1);
    expect(connection.executeSet).toHaveBeenCalledWith(
      [{ statement: 'INSERT INTO t VALUES (?)', values: [[1], [2]] }],
      false,
    );
  });

  it('keeps interleaved tables in order so a parent is never hoisted', async () => {
    await driver.runMany([
      { sql: 'INSERT INTO t (a) VALUES (?)', params: [1] },
      { sql: 'INSERT INTO u (a) VALUES (?)', params: [2] },
      { sql: 'INSERT INTO t (a) VALUES (?)', params: [3] },
    ]);

    expect(connection.executeSet).toHaveBeenCalledWith(
      [
        { statement: 'INSERT INTO t (a) VALUES (?)', values: [[1]] },
        { statement: 'INSERT INTO u (a) VALUES (?)', values: [[2]] },
        { statement: 'INSERT INTO t (a) VALUES (?)', values: [[3]] },
      ],
      true,
    );
  });

  it('keeps different statements and literal value tuples as separate entries', async () => {
    await driver.runMany([
      { sql: 'INSERT INTO t (a) VALUES (?)', params: [1] },
      { sql: 'INSERT INTO u (a) VALUES (?)', params: [2] },
      { sql: 'INSERT INTO t (a, b) VALUES (?, 1)', params: [3] },
      { sql: 'DELETE FROM t WHERE a = ?', params: [1] },
    ]);

    expect(connection.executeSet).toHaveBeenCalledWith(
      [
        { statement: 'INSERT INTO t (a) VALUES (?)', values: [[1]] },
        { statement: 'INSERT INTO u (a) VALUES (?)', values: [[2]] },
        { statement: 'INSERT INTO t (a, b) VALUES (?, 1)', values: [3] },
        { statement: 'DELETE FROM t WHERE a = ?', values: [1] },
      ],
      true,
    );
  });

  it('asks the plugin for its own transaction when a batch runs outside one', async () => {
    await driver.runMany([{ sql: 'DELETE FROM t', params: [] }]);

    expect(connection.executeSet).toHaveBeenCalledWith(
      [{ statement: 'DELETE FROM t', values: [] }],
      true,
    );
  });

  it('does not call the bridge for an empty batch', async () => {
    await driver.runMany([]);

    expect(connection.executeSet).not.toHaveBeenCalled();
  });
});
