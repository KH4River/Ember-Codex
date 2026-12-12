import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { SqlConnection } from '../data/OpSqlitePort';

/** node:sqlite behind the connection shape op-sqlite has: one statement a call. */
export function nodeConnection(path = ':memory:'): SqlConnection {
  const db = new DatabaseSync(path);
  return {
    async execute(sql, params = []) {
      const rows = db.prepare(sql).all(...(params as SQLInputValue[]));
      return { rows: rows as Record<string, unknown>[] };
    },
    close: () => db.close(),
  };
}
