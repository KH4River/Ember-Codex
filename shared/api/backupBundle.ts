import {
  isAdvantagePreference,
  isRollKind,
  ROLL_KINDS,
  type RollPreferences,
} from '../models/Advantage';
import type { PackFile } from '../models/ContentPack';
import type { CharacterFile } from '../characters/exportCharacter';
import type { DatabasePort } from '../db/DatabasePort';
import { listCharacters, loadCharacter } from '../db/repositories/characters';
import { listPacks, markOwn } from '../db/repositories/sources';
import {
  readSettings,
  writeRollPreference,
  writeUiAccent,
  writeUiLocale,
  writeUiScheme,
} from '../db/repositories/settings';
import { isLocale, type Locale } from '../i18n/messages';
import { isAccent, isScheme, type Accent, type Scheme } from '../models/Theme';
import { serverTranslator } from '../i18n/server';
import { exportPack } from '../packs/exportPack';
import type { ImportProgressHandler } from '../packs/importPack';
import { importPackResult } from '../packs/importPackResult';
import { importCharacterResult } from '../characters/importCharacterResult';

/** One file holds every character and every installed pack, so a device can be
 *  moved without copying the SQLite file. The envelope names the format; the
 *  arrays hold the same files the single-item export writes, so a bundle
 *  restores through the same importers a user's file does. */

export interface BackupSettings {
  /** Each field is optional so a bundle written before a setting travelled, or
   *  one that only knows some of them, leaves the others installed. */
  uiLocale?: Locale;
  uiScheme?: Scheme;
  uiAccent?: Accent;
  rollPreferences?: RollPreferences;
}

export interface BackupBundle {
  format: 'ember-codex.bundle';
  formatVersion: 1;
  exportedAt: string;
  /** Optional so a bundle written before settings travelled still restores. */
  settings?: BackupSettings;
  characters: CharacterFile[];
  packs: PackFile[];
  /** The slugs of the packs the player writes, so they stay editable. */
  ownPacks?: string[];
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
  { status: 'ok'; report: BundleRestoreReport } | { status: 'invalid'; problems: string[] };

export async function exportBundle(port: DatabasePort): Promise<string> {
  const packs: PackFile[] = [];
  const installed = await listPacks(port);
  for (const summary of installed) {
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

  const settings = await readSettings(port);
  const bundle: BackupBundle = {
    format: 'ember-codex.bundle',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      uiLocale: settings.uiLocale,
      uiScheme: settings.uiScheme,
      uiAccent: settings.uiAccent,
      rollPreferences: settings.rollPreferences,
    },
    characters,
    packs,
    ownPacks: installed.filter((pack) => pack.isOwn).map((pack) => pack.slug),
  };
  return JSON.stringify(bundle, null, 2);
}

/** Packs restore first because a character names the packs it uses. A pack the
 *  table cannot install is reported and the remaining packs still restore. */
export async function restoreBundle(
  port: DatabasePort,
  contents: string,
  locale: Locale = 'en',
  onProgress?: ImportProgressHandler,
): Promise<BundleRestoreResult> {
  let resolved: Locale = 'en';
  if (isLocale(locale)) resolved = locale;
  const t = serverTranslator(resolved);
  const parsed = parseBundle(contents, t);
  if ('problems' in parsed) {
    return { status: 'invalid', problems: parsed.problems };
  }

  const total = parsed.bundle.packs.length + parsed.bundle.characters.length;
  // Each entry is an equal share of the whole restore.
  const entryProgress = (done: number): ImportProgressHandler => {
    return (progress) => {
      onProgress?.({ ...progress, percent: Math.round((100 * done + progress.percent) / total) });
    };
  };
  const packs = await restorePacks(port, parsed.bundle.packs, resolved, entryProgress);
  for (const slug of parsed.bundle.ownPacks ?? []) await markOwn(port, slug);
  // A cosmetic setting is written only after the pack phase, and only when the
  // bundle carried one this build understands.
  const settings = parsed.bundle.settings;
  if (settings?.uiLocale !== undefined) {
    await writeUiLocale(port, settings.uiLocale);
  }
  if (settings?.uiScheme !== undefined) {
    await writeUiScheme(port, settings.uiScheme);
  }
  if (settings?.uiAccent !== undefined) {
    await writeUiAccent(port, settings.uiAccent);
  }
  for (const kind of ROLL_KINDS) {
    const preference = settings?.rollPreferences?.[kind];
    if (preference !== undefined) await writeRollPreference(port, kind, preference);
  }
  const characters = await restoreCharacters(
    port,
    parsed.bundle.characters,
    resolved,
    (name, index) => {
      entryProgress(parsed.bundle.packs.length + index)({
        phase: name,
        percent: 100,
        rowsWritten: 0,
      });
    },
  );
  return { status: 'ok', report: { characters, packs } };
}

async function restorePacks(
  port: DatabasePort,
  entries: unknown[],
  locale: Locale,
  entryProgress: (done: number) => ImportProgressHandler,
): Promise<BundleRestoreGroup> {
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
      const failure = await installPack(
        port,
        item.entry,
        locale,
        entryProgress(group.added.length),
      );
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
async function installPack(
  port: DatabasePort,
  entry: unknown,
  locale: Locale,
  onProgress: ImportProgressHandler,
): Promise<string | null> {
  try {
    const result = await importPackResult(
      port,
      JSON.stringify(entry),
      { mode: 'replace', locale },
      onProgress,
    );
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
  locale: Locale,
  restored: (name: string, index: number) => void,
): Promise<BundleRestoreGroup> {
  const group: BundleRestoreGroup = { added: [], refused: [] };
  for (const [index, entry] of entries.entries()) {
    const name = entryName(entry, 'character');
    try {
      const result = await importCharacterResult(port, JSON.stringify(entry), {
        mode: 'replace',
        locale,
      });
      if (result.status === 'ok') {
        group.added.push(name);
      } else {
        group.refused.push({ name, reason: reasonsOf(result) });
      }
    } catch (error) {
      group.refused.push({ name, reason: describeError(error) });
    }
    restored(name, index);
  }
  return group;
}

function parseBundle(
  contents: string,
  t: ReturnType<typeof serverTranslator>,
): { bundle: BackupBundle } | { problems: string[] } {
  let input: unknown;
  try {
    input = JSON.parse(contents);
  } catch (error) {
    return {
      problems: [t({ key: 'bundle.badJson', values: { detail: describeError(error) } })],
    };
  }
  if (typeof input !== 'object' || input === null) {
    return { problems: [t({ key: 'bundle.notObject' })] };
  }

  const record = input as Record<string, unknown>;
  if (record['format'] !== 'ember-codex.bundle') {
    return { problems: [t({ key: 'bundle.foreign' })] };
  }
  if (record['formatVersion'] !== 1) {
    return {
      problems: [
        t({
          key: 'bundle.version',
          values: { version: String(record['formatVersion']) },
        }),
      ],
    };
  }
  if (!Array.isArray(record['characters'])) {
    return { problems: [t({ key: 'bundle.noCharacters' })] };
  }
  if (!Array.isArray(record['packs'])) {
    return { problems: [t({ key: 'bundle.noPacks' })] };
  }
  const bundle = record as unknown as BackupBundle;
  if (!Array.isArray(record['ownPacks'])) delete bundle.ownPacks;
  const settings = bundleSettings(record['settings']);
  if (settings !== undefined) {
    bundle.settings = settings;
  } else {
    delete bundle.settings;
  }
  return { bundle };
}

function bundleRollPreferences(value: unknown): RollPreferences | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const known = Object.entries(value).filter(
    ([kind, preference]) => isRollKind(kind) && isAdvantagePreference(preference),
  );
  if (known.length === 0) return undefined;
  return Object.fromEntries(known);
}

/** A cosmetic setting never refuses the whole bundle: an unknown or malformed
 *  value is ignored and the installed value stays. Each understood field
 *  travels independently, so a bundle may carry a language, a scheme, an
 *  accent, or any combination. */
function bundleSettings(value: unknown): BackupSettings | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as {
    uiLocale?: unknown;
    uiScheme?: unknown;
    uiAccent?: unknown;
    rollPreferences?: unknown;
    /** The first theme build put brightness here. */
    uiTheme?: unknown;
  };
  const settings: BackupSettings = {};
  if (isLocale(record.uiLocale)) {
    settings.uiLocale = record.uiLocale;
  }
  if (isScheme(record.uiScheme)) {
    settings.uiScheme = record.uiScheme;
  } else if (isScheme(record.uiTheme)) {
    settings.uiScheme = record.uiTheme;
  }
  if (isAccent(record.uiAccent)) {
    settings.uiAccent = record.uiAccent;
  }
  const rollPreferences = bundleRollPreferences(record.rollPreferences);
  if (rollPreferences !== undefined) {
    settings.rollPreferences = rollPreferences;
  }
  if (
    settings.uiLocale === undefined &&
    settings.uiScheme === undefined &&
    settings.uiAccent === undefined &&
    settings.rollPreferences === undefined
  ) {
    return undefined;
  }
  return settings;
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
  result: { status: 'invalid'; problems: string[] } | { status: 'blocked'; blockers: string[] },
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
