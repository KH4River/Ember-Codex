import type { SQLInputValue } from 'node:sqlite';

import type { DatabasePort, DatabaseStatement } from '../shared/db/DatabasePort';
import type { GameDatabase } from './database';

/** node:sqlite is synchronous; the shared data layer is async because the phone's
 *  driver is. This adapter is the only place main casts between the two. */
export class ElectronDatabasePort implements DatabasePort {
  private reads = 0;

  constructor(private readonly db: GameDatabase) {}

  async open(): Promise<void> {
    // GameDatabase opens in its constructor.
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<void> {
    this.db.run(sql, params as SQLInputValue[]);
  }

  /** node:sqlite is synchronous, so a batch is a prepare-and-run loop in one
   *  IPC turn rather than a single bridge call. */
  async runMany(statements: readonly DatabaseStatement[]): Promise<void> {
    for (const statement of statements) {
      this.db.run(statement.sql, (statement.params ?? []) as SQLInputValue[]);
    }
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    await this.pauseNowAndThen();
    return this.db.all(sql, params as SQLInputValue[]) as T[];
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    await this.pauseNowAndThen();
    return this.db.get(sql, params as SQLInputValue[]) as T | undefined;
  }

  async close(): Promise<void> {
    this.db.close();
  }

  /** Awaiting a synchronous query resolves as a microtask, so a long export
   *  would hold main and no IPC message could arrive. Every 50th read lets
   *  the event loop run first. */
  private async pauseNowAndThen(): Promise<void> {
    this.reads += 1;
    if (this.reads % 50 !== 0) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
}
