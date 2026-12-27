import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { listPackEntries, readAuthoringOptions } from '../db/repositories/authoring';
import { defaultTranslate } from '../packs/diagnostics';
import { CONTENT_KINDS, type AuthoringOptions, type ContentEntry } from '../models/Authoring';
import { loadPackEntry } from '../packs/ownPacks';
import { ensureSrdContent } from '../srd/ensureSrdContent';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { contextMaker } from './context';
import { entryBody } from './entryForm';
import { fieldProblems, type Edit, type FormBody, type FormField } from './form';

/** The edit that writes a field's own value over it. */
function again(field: FormField): Edit {
  if (field.kind === 'toggle') return field.change(field.value);
  if (field.kind === 'many') return field.change(field.value);
  return field.change(field.value);
}

function allFields(body: FormBody): FormField[] {
  const inside = body.parts.flatMap((part) => {
    if (part.kind === 'field') return [part.field];
    if (part.kind === 'group') return allFields(part.body());
    if (part.kind === 'list') return part.rows.flatMap((row) => allFields(row.body()));
    return [];
  });
  return [...body.fields, ...inside];
}

function labelOf(field: FormField): string[] {
  if (field.kind !== 'choice' && field.kind !== 'many') return [];
  const values = [field.value].flat();
  return field.options
    .filter(({ value, label }) => values.includes(value) && value !== '' && value === label)
    .map(({ label }) => `${field.key}: ${label}`);
}

/** An empty list and an absent one say the same, as does rounding down. */
function plain(entry: ContentEntry): unknown {
  return JSON.parse(
    JSON.stringify(entry, (_key, value) => {
      if (value === false || value === 'down') return undefined;
      if (Array.isArray(value) && value.length === 0) return undefined;
      return value;
    }),
  );
}

describe('the forms, over every SRD entry', () => {
  let port: NodeSqlitePort;
  let options: AuthoringOptions;

  beforeAll(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await ensureSrdContent(port);
    options = await readAuthoringOptions(port);
  }, 60_000);

  afterAll(() => port.close());

  it.each(CONTENT_KINDS)(
    'shows a %s as it is and keeps it so',
    async (kind) => {
      const makeContext = contextMaker(options, defaultTranslate);
      const entries = (await listPackEntries(port)).filter((each) => each.kind === kind);
      expect(entries.length).toBeGreaterThan(0);

      for (const { ref } of entries) {
        const entry = (await loadPackEntry(port, kind, ref, false))!;
        const body = entryBody(kind, entry, makeContext(kind, entry));
        const fields = allFields(body);

        expect(fieldProblems(body), ref).toEqual([]);
        expect(fields.flatMap(labelOf), ref).toEqual([]);
        const rewritten = fields.reduce(
          (draft, field) => again(field)(draft),
          entry as ContentEntry,
        );
        expect(plain(rewritten), ref).toEqual(plain(entry));
      }
    },
    60_000,
  );
});
