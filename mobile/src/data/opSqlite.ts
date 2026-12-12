import { open } from '@op-engineering/op-sqlite';

import { createDatabase } from './createDatabase';
import { OpSqlitePort } from './OpSqlitePort';

const connection = (readOnly: boolean) =>
  new OpSqlitePort(() => open({ name: 'ember-codex.db', readOnly }));

export const database = createDatabase(
  { writer: connection(false), reader: connection(true), bulk: connection(true) },
  'en'
);
