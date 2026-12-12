import { open } from '@op-engineering/op-sqlite';

import { createDatabase } from './createDatabase';
import { OpSqlitePort } from './OpSqlitePort';

export const database = createDatabase(
  new OpSqlitePort(() => open({ name: 'ember-codex.db' })),
  'en'
);
