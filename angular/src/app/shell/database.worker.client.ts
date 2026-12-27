import type { AdvantagePreference, RollKind } from '@/models/Advantage';
import type { DatabaseApi, PackImportResult } from '@/api/DatabaseApi';
import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { Ability } from '@/models/Ability';
import type {
  Character,
  CharacterSummary,
  ClassChoice,
  ClassOptions,
  CreationContent,
  OriginChoices,
  PremadeChoice,
  SpeciesDetail,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';
import type { SheetCombatSave, SheetData } from '@/models/Sheet';
import type { Locale } from '@/i18n/messages';
import type { Accent, Scheme } from '@/models/Theme';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { PackSummary } from '@/models/PackSummary';
import type { CustomItemInput, ItemFormOptions } from '@/models/CustomItem';
import type { CustomItemResult } from '@/characters/customItems';
import type {
  AuthoringOptions,
  ContentEntries,
  ContentKind,
  DeleteEntryResult,
  PackDetails,
  PackEntrySummary,
  SaveEntryRequest,
  SaveEntryResult,
  SavePackResult,
} from '@/models/Authoring';
import type { AppSettings } from '@/models/AppSettings';
import type { ImportProgressHandler } from '@/packs/importPack';
import type { ImportTextOptions } from '@/packs/importPackText';
import type { PackRemoval } from '@/packs/removePack';
import type { TranslationResult } from '@/packs/translation';
import type { ContentLanguageResult } from '@/srd/contentLanguage';
import type { BundleRestoreResult } from '@/api/backupBundle';

import { DatabaseTransport } from './database.transport';
import type { ApiRequest, WorkerToMain } from './database.protocol';

type Waiter = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

/** The UI-thread client. It sends typed operations to the worker and never
 *  imports shared/db or shared/packs. */
export class WorkerDatabaseClient implements DatabaseApi {
  private nextId = 1;
  private readonly pending = new Map<number, Waiter>();
  private readonly progress = new Map<number, ImportProgressHandler>();
  private bootReady!: Promise<void>;
  private finishBoot!: () => void;
  private failBoot!: (error: Error) => void;

  private constructor(
    private readonly worker: Worker,
    private readonly transport: DatabaseTransport,
    onProgress?: (progress: { phase: string; percent: number; rowsWritten: number }) => void,
  ) {
    this.bootReady = new Promise<void>((resolve, reject) => {
      this.finishBoot = resolve;
      this.failBoot = reject;
    });
    // A failure is reported by whenReady(); this keeps an unobserved rejection
    // from surfacing as an unhandled rejection before the boot screen asks.
    void this.bootReady.catch(() => undefined);
    worker.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as WorkerToMain;
      if (message.kind === 'boot-progress') {
        onProgress?.({
          phase: message.phase,
          percent: message.percent,
          rowsWritten: message.rowsWritten,
        });
        return;
      }
      if (message.kind === 'boot-ready') {
        this.finishBoot();
        return;
      }
      if (message.kind === 'boot-failed') {
        this.failBoot(new Error(message.error));
        return;
      }
      if (message.kind === 'import-progress') {
        this.progress.get(message.id)?.(message.progress);
        return;
      }
      if (message.kind !== 'api-result') {
        return;
      }
      this.progress.delete(message.id);
      const waiter = this.pending.get(message.id);
      if (waiter === undefined) {
        return;
      }
      this.pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.value);
      } else {
        waiter.reject(new Error(message.error));
      }
    });
    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'the database worker failed');
      this.failBoot(error);
      this.fail(error);
    });
  }

  static async create(
    uiLocale: Locale,
    onProgress?: (progress: { phase: string; percent: number; rowsWritten: number }) => void,
  ): Promise<WorkerDatabaseClient> {
    const worker = new Worker(new URL('./database.worker', import.meta.url), { type: 'module' });
    const transport = new DatabaseTransport(worker);
    const client = new WorkerDatabaseClient(worker, transport, onProgress);
    await transport.connect(uiLocale);
    return client;
  }

  /** Resolves once the worker has opened the database and its content is in
   *  place; rejects with the seed failure. */
  whenReady(): Promise<void> {
    return this.bootReady;
  }

  listAbilities(): Promise<Ability[]> {
    return this.call('listAbilities', []);
  }

  listPacks(): Promise<PackSummary[]> {
    return this.call('listPacks', []);
  }

  getSettings(): Promise<AppSettings> {
    return this.call('getSettings', []);
  }

  setUiLocale(locale: Locale): Promise<void> {
    return this.call('setUiLocale', [locale]);
  }

  setUiScheme(scheme: Scheme): Promise<void> {
    return this.call('setUiScheme', [scheme]);
  }

  setUiAccent(accent: Accent): Promise<void> {
    return this.call('setUiAccent', [accent]);
  }

  setRollPreference(kind: RollKind, preference: AdvantagePreference): Promise<void> {
    return this.call('setRollPreference', [kind, preference]);
  }

  importPack(
    contents: string,
    options?: ImportTextOptions,
    onProgress?: ImportProgressHandler,
  ): Promise<PackImportResult> {
    return this.call('importPack', [contents, options], onProgress);
  }

  exportPack(slug: string, locale?: Locale): Promise<string> {
    return this.call('exportPack', [slug, locale]);
  }

  importTranslation(contents: string, locale?: Locale): Promise<TranslationResult> {
    return this.call('importTranslation', [contents, locale]);
  }

  applyContentLanguage(locale: Locale): Promise<ContentLanguageResult> {
    return this.call('applyContentLanguage', [locale]);
  }

  removePack(slug: string, locale?: Locale): Promise<PackRemoval> {
    return this.call('removePack', [slug, locale]);
  }

  listCharacters(): Promise<CharacterSummary[]> {
    return this.call('listCharacters', []);
  }

  loadCharacter(uuid: string): Promise<Character | null> {
    return this.call('loadCharacter', [uuid]);
  }

  loadSheet(uuid: string): Promise<SheetData | null> {
    return this.call('loadSheet', [uuid]);
  }

  saveCombatState(uuid: string, state: SheetCombatSave): Promise<void> {
    return this.call('saveCombatState', [uuid, state]);
  }

  saveCharacter(character: Character, locale?: Locale): Promise<string> {
    return this.call('saveCharacter', [character, locale]);
  }

  createCustomItem(input: CustomItemInput, locale?: Locale): Promise<CustomItemResult> {
    return this.call('createCustomItem', [input, locale]);
  }

  listItemFormOptions(): Promise<ItemFormOptions> {
    return this.call('listItemFormOptions', []);
  }

  listPackEntries(): Promise<PackEntrySummary[]> {
    return this.call('listPackEntries', []);
  }

  loadPackEntry<K extends ContentKind>(
    kind: K,
    ref: Ref,
    copy: boolean,
  ): Promise<ContentEntries[K] | null> {
    return this.call('loadPackEntry', [kind, ref, copy]);
  }

  listAuthoringOptions(): Promise<AuthoringOptions> {
    return this.call('listAuthoringOptions', []);
  }

  createPack(details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.call('createPack', [details, locale]);
  }

  editPack(slug: string, details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.call('editPack', [slug, details, locale]);
  }

  savePackEntry(request: SaveEntryRequest, locale?: Locale): Promise<SaveEntryResult> {
    return this.call('savePackEntry', [request, locale]);
  }

  deletePackEntry(kind: ContentKind, ref: Ref, locale?: Locale): Promise<DeleteEntryResult> {
    return this.call('deletePackEntry', [kind, ref, locale]);
  }

  deleteCharacter(uuid: string): Promise<boolean> {
    return this.call('deleteCharacter', [uuid]);
  }

  exportCharacter(uuid: string, locale?: Locale): Promise<string> {
    return this.call('exportCharacter', [uuid, locale]);
  }

  importCharacter(
    contents: string,
    options?: CharacterImportTextOptions,
  ): Promise<CharacterImportResult> {
    return this.call('importCharacter', [contents, options]);
  }

  exportBundle(): Promise<string> {
    return this.call('exportBundle', []);
  }

  restoreBundle(contents: string, locale?: Locale): Promise<BundleRestoreResult> {
    return this.call('restoreBundle', [contents, locale]);
  }

  listOrigins(): Promise<OriginChoices> {
    return this.call('listOrigins', []);
  }

  listClasses(): Promise<ClassChoice[]> {
    return this.call('listClasses', []);
  }

  listCreationContent(): Promise<CreationContent> {
    return this.call('listCreationContent', []);
  }

  listPremades(): Promise<PremadeChoice[]> {
    return this.call('listPremades', []);
  }

  listClassOptions(classRef: Ref): Promise<ClassOptions> {
    return this.call('listClassOptions', [classRef]);
  }

  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null> {
    return this.call('getSpeciesDetail', [speciesRef]);
  }

  sqliteVersion(): Promise<string> {
    return this.call('sqliteVersion', []);
  }

  private call<T>(
    method: keyof DatabaseApi,
    args: unknown[],
    onProgress?: ImportProgressHandler,
  ): Promise<T> {
    const id = this.nextId++;
    if (onProgress !== undefined) this.progress.set(id, onProgress);
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => {
          this.progress.delete(id);
          resolve(value as T);
        },
        reject: (error) => {
          this.progress.delete(id);
          reject(error);
        },
      });
      const request: ApiRequest = { kind: 'api', id, method, args };
      this.worker.postMessage(request);
    });
  }

  private fail(error: Error): void {
    for (const waiter of this.pending.values()) {
      waiter.reject(error);
    }
    this.pending.clear();
    this.progress.clear();
  }
}
