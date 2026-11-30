import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';

import type { DatabasePort, DatabaseStatement } from '@/db/DatabasePort';

const DATABASE = 'dnd';
const READ_ONLY = false;
/** One bridge message carries at most this many statements. Larger batches stay
 *  one round trip each rather than pushing megabytes through Android's binder. */
const RUN_MANY_CHUNK = 400;
/** An INSERT whose whole VALUES tuple is placeholders can carry many rows in
 *  one statement; a literal in the tuple would not survive the plugin's
 *  multi-row rewrite. */
const INSERT_VALUES_PLACEHOLDERS = /^\s*INSERT\s+INTO\b[\s\S]*\bVALUES\s*\(\s*\?(?:\s*,\s*\?)*\s*\)\s*;?\s*$/i;

interface ExecuteSetEntry {
  statement: string;
  values: unknown[] | unknown[][];
}

/**
 * The plugin's `executeSet` compiles one statement per entry; the same INSERT
 * repeated for a table's rows can be one statement with a list of value rows
 * (`multipleRowsStatement`). It writes the same rows in the same order and
 * turns a thousand compiled statements into one.
 *
 * A chunk that is only placeholder INSERTs is grouped by its statement text in
 * first-seen order. That is the order the importer first touched each table,
 * which is already its dependency order: grouping moves a table's later rows
 * next to its first, never before a table that was first written earlier. A
 * mixed chunk (an UPDATE or a literal tuple) keeps its exact order.
 */
function mergeInserts(statements: readonly DatabaseStatement[]): ExecuteSetEntry[] {
  // Grouping by statement text would hoist a table's later rows past another
  // table's first row, and an interleaved child (feature, feature_effect,
  // feature) then lands before its parent. Only *consecutive* identical
  // inserts may merge, which keeps the importer's dependency order exact.
  const entries: ExecuteSetEntry[] = [];
  for (const statement of statements) {
    const params = [...(statement.params ?? [])];
    const previous = entries[entries.length - 1];

    if (isMergeableInsert(statement)) {
      const rows = previous?.values;
      const merge =
        previous !== undefined &&
        previous.statement === statement.sql &&
        Array.isArray(rows) &&
        rows.length > 0 &&
        Array.isArray(rows[0]) &&
        (rows[0] as unknown[]).length === params.length;
      if (merge) {
        (rows as unknown[][]).push(params);
      } else {
        entries.push({ statement: statement.sql, values: [params] });
      }
      continue;
    }

    entries.push({ statement: statement.sql, values: params });
  }

  return entries;
}

function isMergeableInsert(statement: DatabaseStatement): boolean {
  return (
    (statement.params?.length ?? 0) > 0 && INSERT_VALUES_PLACEHOLDERS.test(statement.sql)
  );
}


/**
 * Mobile adapter: the Capacitor SQLite plugin over native SQLite. The browser is
 * not a target, so open() refuses there rather than failing obscurely. open() is
 * idempotent, and the service imports this module lazily to keep the plugin out
 * of the initial bundle.
 */
export class CapacitorSqliteDriver implements DatabasePort {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private connection?: SQLiteDBConnection;
  private inTransaction = false;

  async open(): Promise<void> {
    if (this.connection) {
      return;
    }

    if (!Capacitor.isNativePlatform()) {
      throw new Error(
        'The database needs a native shell. Run the app through Electron or on a device; the browser is not a target.',
      );
    }

    const consistent = (await this.sqlite.checkConnectionsConsistency()).result ?? false;
    const exists = (await this.sqlite.isConnection(DATABASE, READ_ONLY)).result ?? false;
    this.connection =
      consistent && exists
        ? await this.sqlite.retrieveConnection(DATABASE, READ_ONLY)
        : await this.sqlite.createConnection(DATABASE, false, 'no-encryption', 1, READ_ONLY);

    await this.connection.open();
    // Per connection. SQLite ignores every FOREIGN KEY without it. Pass
    // transaction=false because the plugin wraps execute() in its own
    // transaction by default, and the pragma is a NO-OP inside one.
    await this.connection.execute('PRAGMA foreign_keys = ON', false);
  }

  async exec(sql: string): Promise<void> {
    if (await this.transaction(sql)) {
      return;
    }
    // transaction=false: the migration runner and importer issue their own
    // BEGIN/COMMIT, and the plugin's implicit transaction would collide.
    await this.requireConnection().execute(sql, false);
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<void> {
    // The plugin wraps every statement in its own transaction by default, and
    // Android refuses to nest one inside an explicit BEGIN.
    await this.requireConnection().run(sql, [...params], !this.inTransaction);
  }

  /** One `executeSet` call carries the whole chunk, so a seed writes thousands
   *  of rows without thousands of binder round trips. Inside an explicit
   *  transaction the plugin is told not to open another one. */
  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    if (statements.length === 0) {
      return;
    }
    const connection = this.requireConnection();
    for (let start = 0; start < statements.length; start += RUN_MANY_CHUNK) {
      const chunk = statements.slice(start, start + RUN_MANY_CHUNK);
      await connection.executeSet(mergeInserts(chunk), !this.inTransaction);
    }
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const result = await this.requireConnection().query(sql, [...params]);
    return (result.values ?? []) as T[];
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const rows = await this.all<T>(sql, params);
    return rows[0];
  }

  async close(): Promise<void> {
    if (!this.connection) {
      return;
    }
    await this.sqlite.closeConnection(DATABASE, READ_ONLY);
    this.connection = undefined;
    this.inTransaction = false;
  }

  /** The plugin exposes transaction control as calls, not SQL, and Android
   *  tracks a raw BEGIN either way. Route the three statements through them. */
  private async transaction(sql: string): Promise<boolean> {
    const command = sql.trim().toUpperCase();
    if (command === 'BEGIN') {
      await this.requireConnection().beginTransaction();
      this.inTransaction = true;
      return true;
    }
    if (command === 'COMMIT') {
      await this.requireConnection().commitTransaction();
      this.inTransaction = false;
      return true;
    }
    if (command === 'ROLLBACK') {
      await this.requireConnection().rollbackTransaction();
      this.inTransaction = false;
      return true;
    }
    return false;
  }

  private requireConnection(): SQLiteDBConnection {
    if (!this.connection) {
      throw new Error('database not open; call open() first');
    }
    return this.connection;
  }
}
