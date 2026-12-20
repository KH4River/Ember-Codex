import type { DatabasePort } from './DatabasePort';
import { runMigrations } from './migrate';
import { MIGRATIONS } from './migrations.generated';

/** Open a port and apply every pending migration. The caller owns the port;
 *  this is the one place the schema is applied, so a host adapter never has to
 *  import the generated SQL. */
export async function openDatabase(port: DatabasePort): Promise<DatabasePort> {
  await port.open();
  await runMigrations(port, MIGRATIONS);
  return port;
}

/** How long a connection waits for another to release the file. */
const BUSY_TIMEOUT_MS = 5000;

/** For the writer of a database that has readers beside it: with a write-ahead
 *  log they keep reading while it writes. Run before `openDatabase`. */
export async function enableWriteAheadLog(port: DatabasePort): Promise<void> {
  await port.open();
  await port.run('PRAGMA journal_mode = WAL');
  await port.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
}

/** Open a connection that only reads. The writer migrates first. */
export async function openReader(port: DatabasePort): Promise<void> {
  await port.open();
  await port.run('PRAGMA query_only = ON');
  await port.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
}
