import type { PackFile } from '../models/ContentPack';
import type { CharacterFile } from '../characters/exportCharacter';
import type { DatabasePort } from '../db/DatabasePort';
import { listCharacters, loadCharacter } from '../db/repositories/characters';
import { listPacks } from '../db/repositories/sources';
import { exportPack } from '../packs/exportPack';
import { importPackResult } from '../packs/importPackResult';
import { importCharacterResult } from '../characters/importCharacterResult';

/** One file holds every character and every installed pack, so a device can be
 *  moved without copying the SQLite file. The envelope names the format; the
 *  arrays hold the same files the single-item export writes, so a bundle
 *  restores through the same importers a user's file does. */

export interface BackupBundle {
  format: 'ember-codex.bundle';
  formatVersion: 1;
  exportedAt: string;
  characters: CharacterFile[];
  packs: PackFile[];
}

export interface BundleRefusal {
  name: string;
  reason: string;
}

export interface BundleRestoreGroup {
  added: string[];
  refused: BundleRefusal[];
}

export interface BundleRestoreReport {
  characters: BundleRestoreGroup;
  packs: BundleRestoreGroup;
}

/** The renderer never receives a thrown importer class across IPC, so a bad
 *  envelope is data too. */
export type BundleRestoreResult =
  | { status: 'ok'; report: BundleRestoreReport }
  | { status: 'invalid'; problems: string[] };

export async function exportBundle(port: DatabasePort): Promise<string> {
  const packs: PackFile[] = [];
  for (const summary of await listPacks(port)) {
    packs.push(JSON.parse(await exportPack(port, summary.slug)) as PackFile);
  }

  const characters: CharacterFile[] = [];
  for (const summary of await listCharacters(port)) {
    const character = await loadCharacter(port, summary.uuid);
    if (character !== undefined) {
      characters.push({
        format: 'ember-codex.character',
        formatVersion: 1,
        character,
      });
    }
  }

  const bundle: BackupBundle = {
    format: 'ember-codex.bundle',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    characters,
    packs,
  };
  return JSON.stringify(bundle, null, 2);
}

/** Packs restore first because a character names the packs it uses. A pack the
 *  table cannot install is reported and the remaining packs still restore. */
export async function restoreBundle(
  port: DatabasePort,
  contents: string,
): Promise<BundleRestoreResult> {
  const parsed = parseBundle(contents);
  if ('problems' in parsed) {
    return { status: 'invalid', problems: parsed.problems };
  }

  const packs = await restorePacks(port, parsed.bundle.packs);
  const characters = await restoreCharacters(port, parsed.bundle.characters);
  return { status: 'ok', report: { characters, packs } };
}

async function restorePacks(port: DatabasePort, entries: unknown[]): Promise<BundleRestoreGroup> {
  const group: BundleRestoreGroup = { added: [], refused: [] };
  let pending: { entry: unknown; name: string }[] = entries.map((entry) => ({
    entry,
    name: entryName(entry, 'pack'),
  }));

  // A pack may name content in another pack, and the bundle carries no
  // dependency order. Retry the refusals while the round installs something;
  // a round that installs nothing is the final answer.
  while (pending.length > 0) {
    const retry: { entry: unknown; name: string; reason: string }[] = [];
    for (const item of pending) {
      const failure = await installPack(port, item.entry);
      if (failure === null) {
        group.added.push(item.name);
        continue;
      }
      retry.push({ ...item, reason: failure });
    }
    if (retry.length === pending.length) {
      for (const item of retry) {
        group.refused.push({ name: item.name, reason: item.reason });
      }
      return group;
    }
    pending = retry;
  }
  return group;
}

/** Null means the pack was installed; the string is the importer's reason. */
async function installPack(port: DatabasePort, entry: unknown): Promise<string | null> {
  try {
    const result = await importPackResult(port, JSON.stringify(entry), { mode: 'replace' });
    if (result.status === 'ok') {
      return null;
    }
    return reasonsOf(result);
  } catch (error) {
    return describeError(error);
  }
}

async function restoreCharacters(
  port: DatabasePort,
  entries: unknown[],
): Promise<BundleRestoreGroup> {
  const group: BundleRestoreGroup = { added: [], refused: [] };
  for (const entry of entries) {
    const name = entryName(entry, 'character');
    try {
      const result = await importCharacterResult(port, JSON.stringify(entry), {
        mode: 'replace',
      });
      if (result.status === 'ok') {
        group.added.push(name);
        continue;
      }
      group.refused.push({ name, reason: reasonsOf(result) });
    } catch (error) {
      group.refused.push({ name, reason: describeError(error) });
    }
  }
  return group;
}

function parseBundle(
  contents: string,
): { bundle: BackupBundle } | { problems: string[] } {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    return { problems: [`a backup file must be valid JSON: ${describeError(error)}`] };
  }
  if (typeof input !== 'object' || input === null) {
    return { problems: ['a backup file must be a JSON object'] };
  }

  const record = input as Record<string, unknown>;
  if (record['format'] !== 'ember-codex.bundle') {
    return { problems: ['this file is not an Ember Codex backup bundle'] };
  }
  if (record['formatVersion'] !== 1) {
    return { problems: [`backup version ${String(record['formatVersion'])} is not supported`] };
  }
  if (!Array.isArray(record['characters'])) {
    return { problems: ['a backup bundle must list its characters'] };
  }
  if (!Array.isArray(record['packs'])) {
    return { problems: ['a backup bundle must list its packs'] };
  }
  return { bundle: record as unknown as BackupBundle };
}

/** A pack names itself under `source.key`, a character file under
 *  `character.name`. A bad entry still gets a label so the refusal can be
 *  shown. */
function entryName(entry: unknown, kind: 'pack' | 'character'): string {
  const fallback = kind === 'pack' ? 'pack' : 'character';
  if (typeof entry !== 'object' || entry === null) {
    return fallback;
  }
  const record = entry as Record<string, unknown>;
  if (kind === 'pack') {
    const source = record['source'];
    if (typeof source === 'object' && source !== null) {
      const key = (source as Record<string, unknown>)['key'];
      if (typeof key === 'string' && key !== '') {
        return key;
      }
    }
    return fallback;
  }

  const character = record['character'];
  if (typeof character === 'object' && character !== null) {
    const name = (character as Record<string, unknown>)['name'];
    if (typeof name === 'string' && name !== '') {
      return name;
    }
  }
  return fallback;
}

function reasonsOf(
  result:
    | { status: 'invalid'; problems: string[] }
    | { status: 'blocked'; blockers: string[] },
): string {
  if (result.status === 'invalid') {
    return result.problems.join(' ');
  }
  return result.blockers.join(' ');
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
