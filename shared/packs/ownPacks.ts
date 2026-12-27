import type { DatabasePort } from '../db/DatabasePort';
import { usagesOfRemovedRows, type RemovedRowUsage } from '../db/repositories/character-usage';
import {
  findPackSource,
  getPack,
  listPacks,
  markOwn,
  upsertPackSource,
  type PackSourceRow,
} from '../db/repositories/sources';
import type {
  ContentEntries,
  ContentEntry,
  ContentKind,
  DeleteEntryResult,
  PackDetails,
  SaveEntryRequest,
  SaveEntryResult,
  SavePackResult,
} from '../models/Authoring';
import type { PackFile, PackSource, Ref } from '../models/ContentPack';
import { CUSTOM_SOURCE_SLUG } from '../models/CustomItem';
import type { PackSummary } from '../models/PackSummary';
import { localiseEntry, qualifyEntry, rekeyEntry } from './copyEntry';
import { defaultTranslate, type Translate } from './diagnostics';
import { exportEntry, exportPack } from './exportPack';
import { importPack, PackImportError, type ImportOptions } from './importPack';
import { dropEntry, emptyFile, entriesOf, putEntry } from './packEntries';
import { parseReference } from './references';
import { declaredKeys, packReferences, PackValidationError } from './validatePack';

/**
 * The packs a player writes. A save reads the pack back as its file, changes
 * one entry and imports the result, so an entry is checked and stored exactly
 * as a file's would be, and rows keep the ids the characters point at.
 */

// ---- Packs ----

export async function createPack(
  port: DatabasePort,
  details: PackDetails,
  locale: string,
  t: Translate = defaultTranslate,
): Promise<SavePackResult> {
  const problems = detailProblems(details, t);
  if (problems.length > 0) return { ok: false, problems };
  const slug = await freeSlug(port, details.name);
  await port.exec('BEGIN');
  try {
    await upsertPackSource(port, sourceOf(slug, details, locale), undefined, slug);
    await markOwn(port, slug);
    await port.exec('COMMIT');
  } catch (error) {
    await port.exec('ROLLBACK');
    throw error;
  }
  return { ok: true, slug };
}

export async function editPack(
  port: DatabasePort,
  slug: string,
  details: PackDetails,
  t: Translate = defaultTranslate,
): Promise<SavePackResult> {
  const pack = await getPack(port, slug);
  if (pack === undefined || !pack.isOwn) return { ok: false, problems: [readOnly(slug, t)] };
  const problems = detailProblems(details, t);
  if (problems.length > 0) return { ok: false, problems };
  const existing = await findPackSource(port, slug);
  await upsertPackSource(port, sourceOf(slug, details, pack.locale), existing, slug);
  return { ok: true, slug };
}

function detailProblems(details: PackDetails, t: Translate): string[] {
  const problems: string[] = [];
  if (details.name.trim() === '') problems.push(t({ key: 'authoring.problem.packName' }));
  if (filled(details.license) !== null && filled(details.attribution) === null) {
    problems.push(t({ key: 'authoring.problem.credit' }));
  }
  return problems;
}

function sourceOf(slug: string, details: PackDetails, locale: string): PackSource {
  return {
    key: slug,
    name: details.name.trim(),
    version: filled(details.version) ?? '1',
    locale,
    license: filled(details.license),
    attribution: filled(details.attribution),
  };
}

function filled(value: string | null): string | null {
  const text = value?.trim() ?? '';
  if (text === '') return null;
  return text;
}

/** `Mi campaña` becomes `mi-campana`, and `mi-campana-2` when that is taken. */
async function freeSlug(port: DatabasePort, name: string): Promise<string> {
  const base = slugOf(name);
  let slug = base;
  for (let copy = 2; (await findPackSource(port, slug)) !== undefined; copy += 1) {
    slug = `${base}-${copy}`;
  }
  return slug;
}

function slugOf(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug === '') return 'pack';
  return slug;
}

// ---- Entries ----

/** An installed entry as a form edits it, or null when it is gone. A copy gets
 *  new keys throughout. */
export async function loadPackEntry<K extends ContentKind>(
  port: DatabasePort,
  kind: K,
  ref: Ref,
  copy: boolean,
): Promise<ContentEntries[K] | null> {
  const { source, key } = parseReference(ref);
  const pack = await findPackSource(port, source ?? '');
  if (pack === undefined) return null;
  const found = await exportEntry(port, kind, pack, key);
  if (found === undefined) return null;
  const entry = await qualifyEntry<ContentEntry>(port, pack.slug, kind, found);
  if (!copy) return entry as ContentEntries[K];
  return rekeyEntry(kind, entry) as ContentEntries[K];
}

export async function savePackEntry(
  port: DatabasePort,
  request: SaveEntryRequest,
  locale: string,
  t: Translate = defaultTranslate,
): Promise<SaveEntryResult> {
  if (request.entry.name.trim() === '') {
    return { ok: false, problems: [t({ key: 'authoring.problem.name' })] };
  }
  const opened = await openTarget(port, request, locale, t);
  if ('problems' in opened) return { ok: false, problems: opened.problems };

  const { file } = opened;
  const slug = file.source.key;
  const entry = localiseEntry(slug, request.kind, {
    ...request.entry,
    name: request.entry.name.trim(),
  });
  const problems = await writeFile(port, file, putEntry(file, request.kind, entry), t);
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, ref: `${slug}/${entry.key}` };
}

export async function deletePackEntry(
  port: DatabasePort,
  kind: ContentKind,
  ref: Ref,
  t: Translate = defaultTranslate,
): Promise<DeleteEntryResult> {
  const { source, key } = parseReference(ref);
  const opened = await openOwn(port, source ?? '', t);
  if ('problems' in opened) return { ok: false, problems: opened.problems };
  const problems = await writeFile(port, opened.file, dropEntry(opened.file, kind, key), t);
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true };
}

type OpenedPack = { file: PackFile } | { problems: string[] };

async function openTarget(
  port: DatabasePort,
  { target }: SaveEntryRequest,
  locale: string,
  t: Translate,
): Promise<OpenedPack> {
  if ('newPack' in target) {
    const problems = detailProblems(target.newPack, t);
    if (problems.length > 0) return { problems };
    const slug = await freeSlug(port, target.newPack.name);
    return { file: emptyFile(sourceOf(slug, target.newPack, locale)) };
  }
  // The pack for one-off items comes back when the player removed it.
  const { pack } = target;
  if (pack === CUSTOM_SOURCE_SLUG && (await findPackSource(port, pack)) === undefined) {
    return { file: emptyFile(sourceOf(pack, CUSTOM_PACK, locale)) };
  }
  return openOwn(port, pack, t);
}

const CUSTOM_PACK: PackDetails = {
  name: 'Custom items',
  version: '1',
  license: null,
  attribution: null,
};

async function openOwn(port: DatabasePort, slug: string, t: Translate): Promise<OpenedPack> {
  const pack = await getPack(port, slug);
  if (pack === undefined || !pack.isOwn) return { problems: [readOnly(slug, t)] };
  return { file: JSON.parse(await exportPack(port, slug, t)) as PackFile };
}

function readOnly(slug: string, t: Translate): string {
  return t({ key: 'authoring.problem.readOnly', values: { pack: slug } });
}

const WRITE: ImportOptions = { mode: 'replace', own: true, strict: true };

/** Installs `after` over `before`, or answers why it cannot be. */
async function writeFile(
  port: DatabasePort,
  before: PackFile,
  after: PackFile,
  t: Translate,
): Promise<string[]> {
  const source = await findPackSource(port, after.source.key);
  if (source !== undefined) {
    const uses = await usesOfRemoved(port, source, before, after, t);
    if (uses.length > 0) return uses;
  }
  try {
    await importPack(port, after, WRITE, undefined, t);
    return [];
  } catch (error) {
    if (error instanceof PackValidationError) return error.problems;
    if (error instanceof PackImportError) return error.blockers;
    // A constraint the validator does not model is a refusal like any other.
    if (error instanceof Error) return [error.message];
    throw error;
  }
}

/** The characters and the other packs that use a row `after` leaves out. */
async function usesOfRemoved(
  port: DatabasePort,
  source: PackSourceRow,
  before: PackFile,
  after: PackFile,
  t: Translate,
): Promise<string[]> {
  const kept = declaredKeys(after);
  const names = namesByKey(before);
  const nameOf = (key: string) => names.get(key) ?? key;
  const uses = new Set<string>();
  for (const { slug, usage } of await usagesOfRemovedRows(port, source.id, kept)) {
    uses.add(characterUse(nameOf(slug), usage, t));
  }
  for (const pack of await listPacks(port)) {
    if (!pack.isOwn || pack.slug === source.slug) continue;
    for (const key of await keysUsedBy(port, pack, source.slug, kept)) {
      uses.add(
        t({ key: 'authoring.problem.usedByPack', values: { name: nameOf(key), pack: pack.name } }),
      );
    }
  }
  return [...uses];
}

function characterUse(name: string, usage: RemovedRowUsage['usage'], t: Translate): string {
  return t({ key: 'authoring.problem.usedBy', values: { name, character: usage.character } });
}

/** The rows of `target` that `pack` names and the new file no longer has. */
async function keysUsedBy(
  port: DatabasePort,
  pack: PackSummary,
  target: string,
  kept: ReturnType<typeof declaredKeys>,
): Promise<string[]> {
  const file = JSON.parse(await exportPack(port, pack.slug)) as PackFile;
  return packReferences(file)
    .map(({ table, value }) => ({ table, ...parseReference(value) }))
    .filter(({ table, source, key }) => source === target && !kept.get(table)?.has(key))
    .map(({ key }) => key);
}

function namesByKey(file: PackFile): Map<string, string> {
  const names = new Map<string, string>();
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    const { key, name } = value as { key?: unknown; name?: unknown };
    if (typeof key === 'string' && typeof name === 'string') names.set(key, name);
    Object.values(value).forEach(visit);
  };
  visit(file);
  return names;
}
