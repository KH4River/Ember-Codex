import type { DatabasePort } from '../db/DatabasePort';
import { isLocale, type Locale } from '../i18n/messages';
import { serverTranslator } from '../i18n/server';
import { KEYED_TABLES, type KeyedTable } from './references';

/**
 * A translation file carries only the text it changes, keyed by the same
 * `table/key` pairs a pack uses. It updates the installed rows in place, so a
 * character keeps every reference and the app needs no second edition of the
 * content and no read-time join.
 *
 * The workflow is: install a pack, then import its translation. Re-importing
 * the pack replaces the rows, so the translation is applied again afterwards.
 */

export interface TranslationFile {
  format: 'ember-codex.translation';
  formatVersion: 1;
  /** The `source.key` whose rows this file translates. */
  source: string;
  locale: Locale;
  /** `"table/key": { name?, description?, casting_time?, spell_range?, duration? }` */
  entries: Record<string, TranslationEntry>;
}

export interface TranslationEntry {
  name?: string;
  description?: string;
  casting_time?: string;
  spell_range?: string;
  duration?: string;
}

export interface TranslationReport {
  source: string;
  locale: Locale;
  /** Entries that updated at least one row. */
  translated: number;
  /** Entries naming no installed row for this pack, left for a later import. */
  missing: string[];
}

export type TranslationResult =
  | { status: 'ok'; report: TranslationReport }
  | { status: 'invalid'; problems: string[] };

/** Only display text crosses the file; structure and ids never do. */
const FIELDS = ['name', 'description', 'casting_time', 'spell_range', 'duration'] as const;
type Field = (typeof FIELDS)[number];

/** The tables a translation may touch: exactly the ones a pack may own. */
const TRANSLATABLE: ReadonlySet<string> = new Set(KEYED_TABLES);

export async function importTranslation(
  port: DatabasePort,
  contents: string,
  locale: Locale = 'en',
): Promise<TranslationResult> {
  const t = serverTranslator(isLocale(locale) ? locale : 'en');
  const parsed = parseTranslation(contents, t);
  if ('problems' in parsed) {
    return { status: 'invalid', problems: parsed.problems };
  }
  const { file } = parsed;

  const source = await port.get<{ id: number }>(
    'SELECT id FROM source WHERE slug = ?',
    [file.source],
  );
  if (source === undefined) {
    return {
      status: 'invalid',
      problems: [t({ key: 'translation.noSource', values: { source: file.source } })],
    };
  }

  const fieldProblems = await unknownFields(port, file, t);
  if (fieldProblems.length > 0) {
    return { status: 'invalid', problems: fieldProblems };
  }

  await port.exec('BEGIN');
  try {
    const report = await applyEntries(port, file, source.id);
    await port.exec('COMMIT');
    return { status: 'ok', report };
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
}

/** A field the table does not have is a typo worth refusing the whole file for;
 *  a row the pack does not have is reported by `applyEntries` instead. */
async function unknownFields(
  port: DatabasePort,
  file: TranslationFile,
  t: ReturnType<typeof serverTranslator>,
): Promise<string[]> {
  const problems: string[] = [];
  const columnsByTable = new Map<string, Set<string>>();
  for (const [entryKey, entry] of Object.entries(file.entries)) {
    const table = entryKey.slice(0, entryKey.indexOf('/')) as KeyedTable;
    const columns = await columnsOf(port, table, columnsByTable);
    for (const field of Object.keys(entry)) {
      if (columns.has(field)) continue;
      problems.push(
        t({
          key: 'translation.unknownField',
          values: { entry: entryKey, field, table },
        }),
      );
    }
  }
  return problems;
}

function parseTranslation(
  contents: string,
  t: ReturnType<typeof serverTranslator>,
): { file: TranslationFile } | { problems: string[] } {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    return {
      problems: [
        t({ key: 'translation.badJson', values: { detail: describeError(error) } }),
      ],
    };
  }
  if (typeof input !== 'object' || input === null) {
    return { problems: [t({ key: 'translation.notObject' })] };
  }
  const record = input as Record<string, unknown>;
  if (record['format'] !== 'ember-codex.translation') {
    return { problems: [t({ key: 'translation.foreign' })] };
  }
  if (record['formatVersion'] !== 1) {
    return {
      problems: [
        t({
          key: 'translation.version',
          values: { version: String(record['formatVersion']) },
        }),
      ],
    };
  }
  if (typeof record['source'] !== 'string' || record['source'].trim() === '') {
    return { problems: [t({ key: 'translation.source' })] };
  }
  if (!isLocale(record['locale'])) {
    return { problems: [t({ key: 'translation.locale' })] };
  }
  if (!isJsonObject(record['entries'])) {
    return { problems: [t({ key: 'translation.entries' })] };
  }

  const entries: Record<string, TranslationEntry> = {};
  for (const [entryKey, value] of Object.entries(record['entries'])) {
    const split = entryKey.indexOf('/');
    const table = split === -1 ? '' : entryKey.slice(0, split);
    const slug = split === -1 ? entryKey : entryKey.slice(split + 1);
    if (!TRANSLATABLE.has(table) || slug === '') {
      return {
        problems: [t({ key: 'translation.unknownTable', values: { entry: entryKey } })],
      };
    }
    if (!isJsonObject(value)) {
      return {
        problems: [t({ key: 'translation.noFields', values: { entry: entryKey } })],
      };
    }
    const entry: TranslationEntry = {};
    let fields = 0;
    for (const field of Object.keys(value)) {
      if (!(FIELDS as readonly string[]).includes(field)) {
        return {
          problems: [
            t({
              key: 'translation.unknownField',
              values: { entry: entryKey, field, table },
            }),
          ],
        };
      }
    }
    for (const field of FIELDS) {
      const text = (value as Record<string, unknown>)[field];
      if (text === undefined) continue;
      if (typeof text !== 'string' || text.trim() === '') {
        return {
          problems: [
            t({
              key: 'translation.emptyValue',
              values: { entry: entryKey, field },
            }),
          ],
        };
      }
      entry[field] = text;
      fields++;
    }
    if (fields === 0) {
      return {
        problems: [t({ key: 'translation.noFields', values: { entry: entryKey } })],
      };
    }
    entries[entryKey] = entry;
  }
  return {
    file: {
      format: 'ember-codex.translation',
      formatVersion: 1,
      source: record['source'],
      locale: record['locale'],
      entries,
    },
  };
}

async function applyEntries(
  port: DatabasePort,
  file: TranslationFile,
  sourceId: number,
): Promise<TranslationReport> {
  const report: TranslationReport = {
    source: file.source,
    locale: file.locale,
    translated: 0,
    missing: [],
  };

  for (const [entryKey, entry] of Object.entries(file.entries)) {
    const split = entryKey.indexOf('/');
    const table = entryKey.slice(0, split) as KeyedTable;
    const slug = entryKey.slice(split + 1);

    const row = await port.get<{ id: number }>(
      `SELECT id FROM "${table}" WHERE source_id = ? AND slug = ?`,
      [sourceId, slug],
    );
    if (row === undefined) {
      report.missing.push(entryKey);
      continue;
    }

    const fields = Object.keys(entry) as Field[];
    const assignments = fields.map((field) => `"${field}" = ?`).join(', ');
    await port.run(`UPDATE "${table}" SET ${assignments} WHERE id = ?`, [
      ...fields.map((field) => entry[field]),
      row.id,
    ]);
    report.translated++;
  }
  return report;
}

async function columnsOf(
  port: DatabasePort,
  table: KeyedTable,
  cache: Map<string, Set<string>>,
): Promise<Set<string>> {
  const known = cache.get(table);
  if (known !== undefined) return known;
  const rows = await port.all<{ name: string }>(`PRAGMA table_info("${table}")`);
  const columns = new Set(rows.map((row) => row.name));
  cache.set(table, columns);
  return columns;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
