import type { DatabasePort } from '../db/DatabasePort';
import type { ContentEntry, ContentKind } from '../models/Authoring';
import type { PackSource } from '../models/ContentPack';
import { entriesOf, entryFile } from './packEntries';
import type { KeyedTable } from './references';
import { declaredKeys, packReferences, type ReferenceSite } from './validatePack';

/** Keys sort in the order they were made, and a pack is read back sorted by
 *  key, so the rows of a form stay where the player put them. */
let lastStamp = 0;

export function newKey(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  const random = Math.floor(Math.random() * 36 ** 4);
  return `${lastStamp.toString(36)}-${random.toString(36).padStart(4, '0')}`;
}

/** The entry with new keys throughout, so a copy never replaces its original. */
export function rekeyEntry<E extends ContentEntry>(kind: ContentKind, entry: E): E {
  const keys = new Map<string, string>();
  const copy = withNewKeys(clone(entry), keys);
  return withReferences(kind, copy, referencesInside(kind, entry), (value) => keys.get(value));
}

/** The entry of `pack` with every reference naming its pack, which is how the
 *  form lists what can be picked. References to its own rows stay bare. */
export async function qualifyEntry<E extends ContentEntry>(
  port: DatabasePort,
  pack: string,
  kind: ContentKind,
  entry: E,
): Promise<E> {
  const outside = bareReferencesOutside(kind, entry);
  const qualified = new Map<string, string>();
  for (const { table, value } of outside) {
    if (await packHas(port, pack, table, value)) {
      qualified.set(`${table} ${value}`, `${pack}/${value}`);
    }
  }
  return withReferences(kind, clone(entry), outside, (value, table) =>
    qualified.get(`${table} ${value}`),
  );
}

/** The entry as `pack` writes it: a reference to the pack itself is bare. */
export function localiseEntry<E extends ContentEntry>(
  pack: string,
  kind: ContentKind,
  entry: E,
): E {
  const prefix = `${pack}/`;
  const sites = packReferences(alone(kind, entry)).filter(({ value }) => value.startsWith(prefix));
  return withReferences(kind, clone(entry), sites, (value) => value.slice(prefix.length));
}

type PackReference = ReferenceSite & { table: KeyedTable };

function referencesInside(kind: ContentKind, entry: ContentEntry): PackReference[] {
  const file = alone(kind, entry);
  const declared = declaredKeys(file);
  return packReferences(file).filter(({ table, value }) => declared.get(table)?.has(value));
}

function bareReferencesOutside(kind: ContentKind, entry: ContentEntry): PackReference[] {
  const file = alone(kind, entry);
  const declared = declaredKeys(file);
  return packReferences(file).filter(
    ({ table, value }) => !value.includes('/') && !declared.get(table)?.has(value),
  );
}

async function packHas(
  port: DatabasePort,
  pack: string,
  table: KeyedTable,
  slug: string,
): Promise<boolean> {
  const row = await port.get<{ id: number }>(
    `SELECT t.id FROM "${table}" t JOIN source s ON s.id = t.source_id
      WHERE s.slug = ? AND t.slug = ?`,
    [pack, slug],
  );
  return row !== undefined;
}

const NO_SOURCE: PackSource = { key: '', name: '', version: '', license: null, attribution: null };

function alone(kind: ContentKind, entry: ContentEntry) {
  return entryFile(NO_SOURCE, kind, entry);
}

/** Writes over the references of `entry`, which the caller has cloned. A
 *  reference `rename` does not know stays as it is. */
function withReferences<E extends ContentEntry>(
  kind: ContentKind,
  entry: E,
  sites: readonly PackReference[],
  rename: (value: string, table: KeyedTable) => string | undefined,
): E {
  const file = alone(kind, entry);
  for (const { atPath, value, table } of sites) {
    const renamed = rename(value, table);
    if (renamed !== undefined) writeAt(file, atPath, renamed);
  }
  return entriesOf(file, kind)[0] as E;
}

/** `spells[0].classes[1]` */
function writeAt(root: object, path: string, value: string): void {
  const steps = path.match(/[^.[\]]+/g) ?? [];
  const last = steps.pop();
  if (last === undefined) return;
  let holder = root as Record<string, unknown>;
  for (const step of steps) holder = holder[step] as Record<string, unknown>;
  holder[last] = value;
}

/** A choice's key is a name within its feature, not the key of a row. */
function withNewKeys<T>(value: T, keys: Map<string, string>): T {
  if (Array.isArray(value)) {
    for (const each of value) withNewKeys(each, keys);
    return value;
  }
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  if (typeof record['key'] === 'string') record['key'] = renewed(record['key'], keys);
  for (const [name, child] of Object.entries(record)) {
    if (name !== 'choices') withNewKeys(child, keys);
  }
  return value;
}

/** Two rows of different tables may share a key, and so may their new one. */
function renewed(key: string, keys: Map<string, string>): string {
  const known = keys.get(key);
  if (known !== undefined) return known;
  const made = newKey();
  keys.set(key, made);
  return made;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
