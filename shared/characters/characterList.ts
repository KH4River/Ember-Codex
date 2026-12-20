import type { CharacterImportResult, DatabaseApi } from '../api/DatabaseApi';
import type { BundleRefusal, BundleRestoreReport } from '../api/backupBundle';
import type { JsonFilesApi } from '../api/JsonFilesApi';
import type { Locale, MessageRef } from '../i18n/messages';
import type { CharacterSummary } from '../models/Character';
import type { Translate } from '../packs/diagnostics';
import type { CharacterWriteMode } from './saveCharacter';
import { characterFileName } from './listRows';

const BACKUP_FILE = 'ember-codex-backup.json';

/** Text already worded by an importer or an error, or a message to word. */
export type Line = string | MessageRef;

export type ListNotice = MessageRef | { restored: { characters: number; packs: number } };

export interface CharacterListState {
  /** Null until a load succeeds. */
  characters: CharacterSummary[] | null;
  problems: Line[];
  warnings: Line[];
  notice: ListNotice | null;
  busy: boolean;
  /** An import waiting for replace or keep-both. */
  pendingImport: { contents: string; installed: CharacterSummary } | null;
  confirmingRemoval: CharacterSummary | null;
}

export type CharacterListApi = Pick<
  DatabaseApi,
  | 'listCharacters'
  | 'deleteCharacter'
  | 'exportCharacter'
  | 'importCharacter'
  | 'exportBundle'
  | 'restoreBundle'
>;

/** What the file actions need. An app without those screens passes none, and
 *  the actions do nothing. */
export interface ListDevice {
  files: JsonFilesApi;
  locale(): Locale;
  /** Takes up the language and theme a restored backup carried. */
  adopt(): Promise<void>;
}

export type CharacterList = ReturnType<typeof createCharacterList>;

/** The stored characters and what can be done with them. */
export function createCharacterList(api: CharacterListApi, device?: ListDevice) {
  let state: CharacterListState = {
    characters: null,
    problems: [],
    warnings: [],
    notice: null,
    busy: false,
    pendingImport: null,
    confirmingRemoval: null,
  };
  const listeners = new Set<() => void>();

  function set(change: Partial<CharacterListState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function reload(): Promise<void> {
    try {
      set({ characters: await api.listCharacters() });
    } catch (error) {
      set({ problems: [problemOf(error)] });
    }
  }

  async function busyDuring(work: () => Promise<void>): Promise<void> {
    if (state.busy) return;
    set({ busy: true, problems: [], warnings: [], notice: null });
    try {
      await work();
    } catch (error) {
      set({ problems: [problemOf(error)] });
    } finally {
      set({ busy: false });
    }
  }

  async function withDevice(work: (device: ListDevice) => Promise<void>): Promise<void> {
    if (device === undefined) return;
    await busyDuring(() => work(device));
  }

  async function importContents(
    contents: string,
    locale: Locale,
    mode?: CharacterWriteMode
  ): Promise<void> {
    await handleImport(await api.importCharacter(contents, { mode, locale }));
  }

  async function handleImport(result: CharacterImportResult): Promise<void> {
    if (result.status === 'invalid') {
      set({ problems: result.problems });
      return;
    }
    if (result.status === 'blocked') {
      set({ problems: result.blockers });
      return;
    }
    const { outcome } = result;
    if (outcome.status === 'needs-mode') {
      const { contents, installed } = outcome;
      set({ warnings: outcome.warnings, pendingImport: { contents, installed } });
      return;
    }
    set({
      warnings: outcome.warnings,
      pendingImport: null,
      notice: { key: 'list.notice.imported', values: { name: outcome.character.name } },
    });
    await reload();
  }

  async function answerImport(mode: CharacterWriteMode): Promise<void> {
    const pending = state.pendingImport;
    if (pending === null) return;
    await withDevice((device) => importContents(pending.contents, device.locale(), mode));
  }

  async function removeStored(character: CharacterSummary): Promise<void> {
    await api.deleteCharacter(character.uuid);
    let pendingImport = state.pendingImport;
    // "Replace it" would bring the removed character back.
    if (pendingImport?.installed.uuid === character.uuid) pendingImport = null;
    set({
      pendingImport,
      confirmingRemoval: null,
      notice: { key: 'list.notice.removed', values: { name: character.name } },
    });
    await reload();
  }

  return {
    state: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load(): Promise<void> {
      set({ problems: [] });
      return reload();
    },
    importPicked(): Promise<void> {
      return withDevice(async (device) => {
        const opened = await device.files.openJson(device.locale());
        if (opened === null) return;
        await importContents(opened.contents, device.locale());
      });
    },
    replaceInstalled: () => answerImport('replace'),
    keepBoth: () => answerImport('keep-both'),
    cancelImport(): void {
      if (state.busy) return;
      set({ pendingImport: null });
    },
    exportCharacter(character: CharacterSummary): Promise<void> {
      return withDevice(async (device) => {
        const contents = await api.exportCharacter(character.uuid, device.locale());
        const fileName = characterFileName(character.name);
        if (await device.files.saveJson(contents, fileName, device.locale())) {
          set({ notice: { key: 'list.notice.exported', values: { name: character.name } } });
        }
      });
    },
    /** One file for the whole device. */
    exportBackup(): Promise<void> {
      return withDevice(async (device) => {
        const contents = await api.exportBundle();
        if (await device.files.saveJson(contents, BACKUP_FILE, device.locale())) {
          set({ notice: { key: 'list.notice.backup' } });
        }
      });
    },
    restoreBackup(): Promise<void> {
      return withDevice(async (device) => {
        const opened = await device.files.openJson(device.locale());
        if (opened === null) return;
        const result = await api.restoreBundle(opened.contents, device.locale());
        if (result.status === 'invalid') {
          set({ problems: result.problems });
          return;
        }
        // The file carried a language and a theme; they apply now instead of on
        // the next launch.
        await device.adopt();
        set({ warnings: refusalLines(result.report), notice: restoreNotice(result.report) });
        await reload();
      });
    },
    askToRemove(character: CharacterSummary): void {
      if (state.busy) return;
      set({ confirmingRemoval: character });
    },
    cancelRemoval(): void {
      if (state.busy) return;
      set({ confirmingRemoval: null });
    },
    remove(character: CharacterSummary): Promise<void> {
      return busyDuring(() => removeStored(character));
    },
  };
}

export function lineText(line: Line, t: Translate): string {
  if (typeof line === 'string') return line;
  return t(line);
}

export function noticeText(notice: ListNotice, t: Translate): string {
  if (!('restored' in notice)) return t(notice);
  const { characters, packs } = notice.restored;
  return t({
    key: 'list.restore.summary',
    values: {
      characters: countLabel(characters, 'character', t),
      packs: countLabel(packs, 'pack', t),
    },
  });
}

function countLabel(count: number, kind: 'character' | 'pack', t: Translate): string {
  if (count === 1) return t({ key: `list.count.${kind}.one` });
  return t({ key: `list.count.${kind}.many`, values: { count } });
}

function restoreNotice(report: BundleRestoreReport): ListNotice {
  return {
    restored: { characters: report.characters.added.length, packs: report.packs.added.length },
  };
}

/** A refusal names the item and the importer's own reason, so the player can
 *  install the missing pack or fix the file. */
function refusalLines(report: BundleRestoreReport): MessageRef[] {
  const refused: BundleRefusal[] = [...report.packs.refused, ...report.characters.refused];
  return refused.map(({ name, reason }) => ({
    key: 'list.restore.refused',
    values: { name, reason },
  }));
}

function problemOf(error: unknown): Line {
  if (error instanceof Error) return error.message;
  return { key: 'error.characterOperation' };
}
