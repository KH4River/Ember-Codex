import type { DatabasePort, DatabaseStatement } from '../../../shared/db/DatabasePort';
import { splitStatements } from '../../../shared/db/splitStatements';

/** The part of an op-sqlite connection the port uses. */
export interface SqlConnection {
  execute(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  close(): void;
}

export class OpSqlitePort implements DatabasePort {
  private connection: SqlConnection | null = null;

  constructor(private readonly connect: () => SqlConnection) {}

  async open(): Promise<void> {
    if (this.connection) {
      return;
    }
    this.connection = this.connect();
    await this.run('PRAGMA foreign_keys = ON');
  }

  async exec(sql: string): Promise<void> {
    for (const statement of splitStatements(sql)) {
      await this.run(statement);
    }
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<void> {
    await this.all(sql, params);
  }

  // Not executeBatch: it opens a transaction of its own, and callers hold one.
  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    for (const statement of statements) {
      await this.run(statement.sql, statement.params);
    }
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    if (!this.connection) {
      throw new Error('The database is not open.');
    }
    const result = await this.connection.execute(sql, [...params]);
    return result.rows as T[];
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const rows = await this.all<T>(sql, params);
    return rows[0];
  }

  async close(): Promise<void> {
    this.connection?.close();
    this.connection = null;
  }
}
