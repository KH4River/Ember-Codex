import { open } from '@op-engineering/op-sqlite';

import { preferredLocale } from '../../../shared/i18n/preferredLocale';
import { deviceLanguages } from '../platform/deviceLanguages';
import { importNotification } from '../platform/importNotification';
import { createDatabase } from './createDatabase';
import { notifyDatabase } from './notifyDatabase';
import { OpSqlitePort } from './OpSqlitePort';

const connection = (readOnly: boolean) =>
  new OpSqlitePort(() => open({ name: 'ember-codex.db', readOnly }));

export const database = notifyDatabase(
  createDatabase(
    {
      writer: connection(false),
      reader: connection(true),
      bulk: connection(true),
    },
    deviceLanguages()
  ),
  preferredLocale(deviceLanguages()),
  importNotification
);
