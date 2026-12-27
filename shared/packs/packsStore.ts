import type { DatabaseApi, PackImportResult } from '../api/DatabaseApi';
import type { JsonFilesApi } from '../api/JsonFilesApi';
import type { Line } from '../characters/characterList';
import { EN } from '../i18n/en';
import { hasMessage, type Locale, type MessageRef } from '../i18n/messages';
import type { PackDetails, SavePackResult } from '../models/Authoring';
import { CUSTOM_SOURCE_SLUG } from '../models/CustomItem';
import type { PackSummary } from '../models/PackSummary';
import type { Translate } from './diagnostics';
import type { ImportCount, ImportProgress, ImportResult } from './importPack';
import type { ImportTextOptions } from './importPackText';
import type { TranslationReport } from './translation';

export type PacksApi = Pick<
  DatabaseApi,
  | 'listPacks'
  | 'importPack'
  | 'exportPack'
  | 'importTranslation'
  | 'removePack'
  | 'createPack'
  | 'editPack'
>;

export interface PendingPackImport {
  contents: string;
  installed: PackSummary;
}

/** What the last import attempt did, including a refusal. */
export interface ImportReport {
  /** Null when validation refused the file before its source was read. */
  name: string | null;
  status: 'imported' | 'refused';
  counts: ImportCount[];
  added: number;
  updated: number;
  rowsWritten: number;
  elapsedMs: number;
  warnings: string[];
  reasons: string[];
}

/** The name and terms of a pack being written. */
export interface PackDetailsDraft {
  /** The pack they belong to, or null for a new one. */
  slug: string | null;
  details: PackDetails;
  problems: string[];
}

/** What a new pack starts from. */
export const NEW_PACK: PackDetails = {
  name: '',
  version: '1.0.0',
  license: null,
  attribution: null,
};

export interface PacksState {
  packs: PackSummary[];
  problems: Line[];
  /** Sentences to show together. */
  notice: MessageRef[] | null;
  busy: boolean;
  importProgress: ImportProgress | null;
  lastImport: ImportReport | null;
  /** An import waiting for replace or keep-both. */
  pendingImport: PendingPackImport | null;
  /** The key typed for a second copy. */
  newKey: string;
  confirmingRemoval: PackSummary | null;
  writing: PackDetailsDraft | null;
}

export type PacksStore = ReturnType<typeof createPacksStore>;

/** The installed packs and what can be done with them. */
export function createPacksStore(api: PacksApi, files: JsonFilesApi, locale: () => Locale) {
  let state: PacksState = {
    packs: [],
    problems: [],
    notice: null,
    busy: false,
    importProgress: null,
    lastImport: null,
    pendingImport: null,
    newKey: '',
    confirmingRemoval: null,
    writing: null,
  };
  const listeners = new Set<() => void>();

  function set(change: Partial<PacksState>): void {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  async function reload(): Promise<void> {
    try {
      set({ packs: await api.listPacks() });
    } catch (error) {
      set({ problems: [problemOf(error)] });
    }
  }

  async function busyDuring(work: () => Promise<void>): Promise<void> {
    if (state.busy) return;
    set({ busy: true, problems: [], notice: null, importProgress: null });
    try {
      await work();
    } catch (error) {
      set({ problems: [problemOf(error)] });
    } finally {
      set({ busy: false });
    }
  }

  async function importContents(contents: string, options: ImportTextOptions): Promise<void> {
    const result = await api.importPack(
      contents,
      { ...options, locale: locale() },
      (importProgress) => set({ importProgress })
    );
    await handleImport(result);
  }

  async function handleImport(result: PackImportResult): Promise<void> {
    if (result.status === 'invalid') {
      set({ lastImport: refusal(result.problems) });
      return;
    }
    if (result.status === 'blocked') {
      set({ lastImport: refusal(result.blockers) });
      return;
    }
    const { outcome } = result;
    if (outcome.status === 'needs-mode') {
      const { contents, installed } = outcome;
      set({ pendingImport: { contents, installed }, newKey: '' });
      return;
    }
    set({
      lastImport: report(outcome.file.source.name, outcome.result),
      pendingImport: null,
      newKey: '',
    });
    await reload();
  }

  async function answerImport(pending: PendingPackImport, options: ImportTextOptions) {
    await busyDuring(async () => {
      set({ lastImport: null });
      await importContents(pending.contents, options);
    });
  }

  async function translate(contents: string): Promise<void> {
    const result = await api.importTranslation(contents, locale());
    if (result.status === 'invalid') {
      set({ problems: result.problems });
      return;
    }
    set({ notice: translationNotice(result.report) });
    await reload();
  }

  async function removeInstalled(pack: PackSummary): Promise<void> {
    const outcome = await api.removePack(pack.slug, locale());
    if (!outcome.removed) {
      set({ problems: outcome.blockers });
      return;
    }
    // "Replace" would install the removed pack again.
    if (state.pendingImport?.installed.slug === pack.slug) {
      set({ pendingImport: null, newKey: '' });
    }
    set({
      confirmingRemoval: null,
      notice: [{ key: 'packs.removed', values: { slug: pack.slug } }],
    });
    await reload();
  }

  async function writeDetails({ slug, details }: PackDetailsDraft): Promise<void> {
    let result: SavePackResult;
    if (slug === null) result = await api.createPack(details, locale());
    else result = await api.editPack(slug, details, locale());
    if (!result.ok) {
      set({ writing: { slug, details, problems: result.problems } });
      return;
    }
    set({ writing: null, notice: [{ key: 'packs.saved', values: { name: details.name } }] });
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
      return busyDuring(async () => {
        set({ lastImport: null });
        const opened = await files.openJson(locale());
        if (opened === null) return;
        set({ pendingImport: null, newKey: '' });
        await importContents(opened.contents, {});
      });
    },
    /** A pack drafted here rather than picked from a file. */
    importDrafted(contents: string): Promise<void> {
      return busyDuring(async () => {
        set({ lastImport: null, pendingImport: null, newKey: '' });
        await importContents(contents, {});
      });
    },
    importTranslation(): Promise<void> {
      return busyDuring(async () => {
        const opened = await files.openJson(locale());
        if (opened === null) return;
        set({ lastImport: null });
        await translate(opened.contents);
      });
    },
    setNewKey(newKey: string): void {
      set({ newKey });
    },
    async replaceInstalled(): Promise<void> {
      const pending = state.pendingImport;
      if (pending === null) return;
      await answerImport(pending, { mode: 'replace' });
    },
    async keepBoth(): Promise<void> {
      const pending = state.pendingImport;
      if (pending === null) return;
      const newSlug = state.newKey.trim();
      if (newSlug === '') {
        set({ problems: [{ key: 'packs.enterNewKey' }] });
        return;
      }
      await answerImport(pending, { mode: 'keep-both', newSlug });
    },
    cancelImport(): void {
      if (state.busy) return;
      set({ pendingImport: null, newKey: '' });
    },
    exportPack(slug: string): Promise<void> {
      return busyDuring(async () => {
        const contents = await api.exportPack(slug, locale());
        if (await files.saveJson(contents, packFileName(slug), locale())) {
          set({ notice: [{ key: 'packs.exported', values: { slug } }] });
        }
      });
    },
    newPack(): void {
      set({ writing: { slug: null, details: NEW_PACK, problems: [] }, notice: null });
    },
    editDetails({ slug, name, version, license, attribution }: PackSummary): void {
      const details = { name, version, license, attribution };
      set({ writing: { slug, details, problems: [] }, notice: null });
    },
    writeDetails(change: Partial<PackDetails>): void {
      if (state.writing === null) return;
      const { writing } = state;
      set({ writing: { ...writing, details: { ...writing.details, ...change } } });
    },
    cancelDetails(): void {
      set({ writing: null });
    },
    async saveDetails(): Promise<void> {
      const { writing } = state;
      if (writing !== null) await busyDuring(() => writeDetails(writing));
    },
    askToRemove(pack: PackSummary): void {
      if (state.busy) return;
      set({ confirmingRemoval: pack });
    },
    cancelRemoval(): void {
      if (state.busy) return;
      set({ confirmingRemoval: null });
    },
    remove(pack: PackSummary): Promise<void> {
      return busyDuring(() => removeInstalled(pack));
    },
  };
}

/** The key offered for a second copy. */
export function suggestedKey(installed: PackSummary): string {
  return `${installed.slug}-v2`;
}

/** The pack of the player's own items keeps the name the app gives it. */
export function hasOwnDetails({ slug, isOwn }: PackSummary): boolean {
  return isOwn && slug !== CUSTOM_SOURCE_SLUG;
}

/** The packs whose terms ask to be credited. */
export function creditedPacks(packs: readonly PackSummary[]): PackSummary[] {
  return packs.filter((pack) => pack.attribution !== null);
}

/** What an import added and updated, with how many entries it skipped. */
export function totalsText(
  report: Pick<ImportReport, 'added' | 'updated' | 'rowsWritten' | 'warnings'>,
  t: Translate
): string {
  const { added, updated, rowsWritten: rows } = report;
  const totals = t({ key: 'packs.totals', values: { added, updated, rows } });
  if (report.warnings.length === 0) return totals;
  return totals + t({ key: 'packs.skippedCount', values: { count: report.warnings.length } });
}

/** A count row names a table. An unknown one keeps its key rather than
 *  disappearing from the report. */
export function countLine(count: ImportCount, t: Translate): string {
  return t({
    key: 'packs.counts',
    values: {
      table: tableLabel(count.table, t),
      added: count.inserted,
      updated: count.updated,
    },
  });
}

export function packsNoticeText(notice: MessageRef[], t: Translate): string {
  return notice.map(t).join(' ');
}

function tableLabel(table: string, t: Translate): string {
  const key = `pack.table.${table}`;
  if (!hasMessage(EN, key)) return table;
  return t({ key });
}

/** The slug is a key, not a path: anything it cannot hold becomes `_`. */
function packFileName(slug: string): string {
  return `${slug.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;
}

function translationNotice({ translated, source, missing }: TranslationReport): MessageRef[] {
  const done: MessageRef = {
    key: 'packs.translationDone',
    values: { count: translated, source },
  };
  if (missing.length === 0) return [done];
  return [done, { key: 'packs.translationMissing', values: { count: missing.length } }];
}

/** The pack of the player's own items is the app's, so its name follows the
 *  language; any other pack keeps the name it was written with. */
export function packLabel(pack: Pick<PackSummary, 'slug' | 'name'>, t: Translate): string {
  if (pack.slug === CUSTOM_SOURCE_SLUG) return t({ key: 'packs.customItems' });
  return pack.name;
}

function report(name: string, result: ImportResult): ImportReport {
  return {
    name,
    status: 'imported',
    counts: result.counts,
    added: sum(result.counts, 'inserted'),
    updated: sum(result.counts, 'updated'),
    rowsWritten: result.rowsWritten,
    elapsedMs: result.elapsedMs,
    warnings: result.warnings,
    reasons: [],
  };
}

function refusal(reasons: string[]): ImportReport {
  return {
    name: null,
    status: 'refused',
    counts: [],
    added: 0,
    updated: 0,
    rowsWritten: 0,
    elapsedMs: 0,
    warnings: [],
    reasons,
  };
}

function sum(counts: readonly ImportCount[], key: 'inserted' | 'updated'): number {
  let total = 0;
  for (const count of counts) total += count[key];
  return total;
}

function problemOf(error: unknown): Line {
  if (error instanceof Error) return error.message;
  return { key: 'error.packOperation' };
}
