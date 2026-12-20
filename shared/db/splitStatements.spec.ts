import { DatabaseSync } from 'node:sqlite';

import { MIGRATIONS } from './migrations.generated';
import { splitStatements } from './splitStatements';

describe('splitStatements', () => {
  it('keeps a trigger body in one statement', () => {
    const sql =
      'CREATE TRIGGER a AFTER INSERT ON t BEGIN\n  DELETE FROM u;\nEND;\nPRAGMA user_version = 1;';
    expect(splitStatements(sql)).toHaveLength(2);
  });

  it('builds the same schema as running each migration whole', () => {
    const whole = new DatabaseSync(':memory:');
    const split = new DatabaseSync(':memory:');
    for (const migration of MIGRATIONS) {
      whole.exec(migration);
      for (const statement of splitStatements(migration)) split.exec(statement);
    }
    const names = (db: DatabaseSync) =>
      db.prepare('SELECT type, name FROM sqlite_master ORDER BY type, name').all();
    expect(names(split)).toEqual(names(whole));
  });
});
