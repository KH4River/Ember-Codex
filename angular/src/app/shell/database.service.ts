import type { AdvantagePreference, RollKind } from '@/models/Advantage';
import { Injectable, inject, signal } from '@angular/core';

import type { DatabaseApi, PackImportResult } from '@/api/DatabaseApi';
import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { SheetCombatSave, SheetData } from '@/models/Sheet';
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
import type { Locale } from '@/i18n/messages';
import type { Accent, Scheme } from '@/models/Theme';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { PackSummary } from '@/models/PackSummary';
import type { AppSettings } from '@/models/AppSettings';
import type { ImportProgressHandler } from '@/packs/importPack';
import { importSucceeded } from '@/packs/importNotification';
import type { ImportTextOptions } from '@/packs/importPackText';
import type { PackRemoval } from '@/packs/removePack';
import type { TranslationResult } from '@/packs/translation';
import type { ContentLanguageResult } from '@/srd/contentLanguage';
import type { BundleRestoreResult } from '@/api/backupBundle';

import type { WorkerDatabaseClient } from './database.worker.client';
import { ImportNotificationService } from './import-notification.service';

/** How far the first-launch seed is, for the boot screen. */
export interface SeedProgress {
  phase: string;
  percent: number;
  rowsWritten: number;
}

/**
 * The renderer's typed database client. Desktop answers through the preload;
 * mobile answers through a worker that owns shared/db, so the UI thread never
 * loads the data layer.
 */
@Injectable({ providedIn: 'root' })
export class DatabaseService implements DatabaseApi {
  private readonly notification = inject(ImportNotificationService);
  private worker?: Promise<WorkerDatabaseClient>;
  private prepared?: Promise<void>;
  /** The locale handed to `prepare`; every other database call happens after
   *  it. */
  private uiLocale: Locale = 'en';

  /** Rows the worker's first-launch seed has written so far. Zero on desktop,
   *  whose main process seeds before the window exists. */
  readonly seedProgress = signal<SeedProgress>({
    phase: '',
    percent: 0,
    rowsWritten: 0,
  });

  listAbilities(): Promise<Ability[]> {
    return this.call((api) => api.listAbilities());
  }

  listPacks(): Promise<PackSummary[]> {
    return this.call((api) => api.listPacks());
  }

  getSettings(): Promise<AppSettings> {
    return this.call((api) => api.getSettings());
  }

  setUiLocale(locale: Locale): Promise<void> {
    return this.call((api) => api.setUiLocale(locale));
  }

  setUiScheme(scheme: Scheme): Promise<void> {
    return this.call((api) => api.setUiScheme(scheme));
  }

  setUiAccent(accent: Accent): Promise<void> {
    return this.call((api) => api.setUiAccent(accent));
  }

  setRollPreference(kind: RollKind, preference: AdvantagePreference): Promise<void> {
    return this.call((api) => api.setRollPreference(kind, preference));
  }

  importPack(
    contents: string,
    options?: ImportTextOptions,
    onProgress?: ImportProgressHandler,
  ): Promise<PackImportResult> {
    return this.notification.during(
      (report) =>
        this.call((api) =>
          api.importPack(contents, options, (progress) => {
            report(progress);
            onProgress?.(progress);
          }),
        ),
      importSucceeded,
    );
  }

  exportPack(slug: string, locale?: Locale): Promise<string> {
    return this.call((api) => api.exportPack(slug, locale));
  }

  importTranslation(contents: string, locale?: Locale): Promise<TranslationResult> {
    return this.call((api) => api.importTranslation(contents, locale));
  }

  applyContentLanguage(locale: Locale): Promise<ContentLanguageResult> {
    return this.call((api) => api.applyContentLanguage(locale));
  }

  removePack(slug: string, locale?: Locale): Promise<PackRemoval> {
    return this.call((api) => api.removePack(slug, locale));
  }

  listCharacters(): Promise<CharacterSummary[]> {
    return this.call((api) => api.listCharacters());
  }

  loadCharacter(uuid: string): Promise<Character | null> {
    return this.call((api) => api.loadCharacter(uuid));
  }

  loadSheet(uuid: string): Promise<SheetData | null> {
    return this.call((api) => api.loadSheet(uuid));
  }

  saveCombatState(uuid: string, state: SheetCombatSave): Promise<void> {
    return this.call((api) => api.saveCombatState(uuid, state));
  }

  saveCharacter(character: Character, locale?: Locale): Promise<string> {
    return this.call((api) => api.saveCharacter(character, locale));
  }

  createCustomItem(input: CustomItemInput, locale?: Locale): Promise<CustomItemResult> {
    return this.call((api) => api.createCustomItem(input, locale));
  }

  listItemFormOptions(): Promise<ItemFormOptions> {
    return this.call((api) => api.listItemFormOptions());
  }

  listPackEntries(): Promise<PackEntrySummary[]> {
    return this.call((api) => api.listPackEntries());
  }

  loadPackEntry<K extends ContentKind>(
    kind: K,
    ref: Ref,
    copy: boolean,
  ): Promise<ContentEntries[K] | null> {
    return this.call((api) => api.loadPackEntry(kind, ref, copy));
  }

  listAuthoringOptions(): Promise<AuthoringOptions> {
    return this.call((api) => api.listAuthoringOptions());
  }

  createPack(details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.call((api) => api.createPack(details, locale));
  }

  editPack(slug: string, details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.call((api) => api.editPack(slug, details, locale));
  }

  savePackEntry(request: SaveEntryRequest, locale?: Locale): Promise<SaveEntryResult> {
    return this.call((api) => api.savePackEntry(request, locale));
  }

  deletePackEntry(kind: ContentKind, ref: Ref, locale?: Locale): Promise<DeleteEntryResult> {
    return this.call((api) => api.deletePackEntry(kind, ref, locale));
  }

  deleteCharacter(uuid: string): Promise<boolean> {
    return this.call((api) => api.deleteCharacter(uuid));
  }

  exportCharacter(uuid: string, locale?: Locale): Promise<string> {
    return this.call((api) => api.exportCharacter(uuid, locale));
  }

  importCharacter(
    contents: string,
    options?: CharacterImportTextOptions,
  ): Promise<CharacterImportResult> {
    return this.call((api) => api.importCharacter(contents, options));
  }

  exportBundle(): Promise<string> {
    return this.call((api) => api.exportBundle());
  }

  restoreBundle(contents: string, locale?: Locale): Promise<BundleRestoreResult> {
    return this.call((api) => api.restoreBundle(contents, locale));
  }

  listOrigins(): Promise<OriginChoices> {
    return this.call((api) => api.listOrigins());
  }

  listClasses(): Promise<ClassChoice[]> {
    return this.call((api) => api.listClasses());
  }

  listCreationContent(): Promise<CreationContent> {
    return this.call((api) => api.listCreationContent());
  }

  listPremades(): Promise<PremadeChoice[]> {
    return this.call((api) => api.listPremades());
  }

  listClassOptions(classRef: Ref): Promise<ClassOptions> {
    return this.call((api) => api.listClassOptions(classRef));
  }

  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null> {
    return this.call((api) => api.getSpeciesDetail(speciesRef));
  }

  sqliteVersion(): Promise<string> {
    return this.call((api) => api.sqliteVersion());
  }

  /**
   * Resolves when the database is open and its content is ready to read. The
   * boot screen awaits this; it is idempotent, and a failure is reported rather
   * than swallowed so the screen can offer a retry. `uiLocale` is the language
   * the renderer will show, so a first launch seeds that edition instead of
   * reseeding it after the app is already visible.
   */
  prepare(uiLocale: Locale): Promise<void> {
    this.uiLocale = uiLocale;
    this.prepared ??= this.whenReady(uiLocale);
    return this.prepared;
  }

  private async whenReady(uiLocale: Locale): Promise<void> {
    const desktop = window.electronAPI?.database;
    if (desktop !== undefined) {
      // Main seeded with the database's stored choice before the window
      // existed. On a first launch that is the migration default, so the
      // renderer's choice is applied here, still behind the boot screen.
      await desktop.sqliteVersion();
      await desktop.setUiLocale(uiLocale);
      await desktop.applyContentLanguage(uiLocale);
      return;
    }
    const client = await this.workerClient();
    try {
      await client.whenReady();
      this.notification.finish();
    } catch (error) {
      this.notification.finish(true);
      throw error;
    }
  }

  private workerClient(): Promise<WorkerDatabaseClient> {
    this.worker ??= import('./database.worker.client').then(({ WorkerDatabaseClient }) =>
      WorkerDatabaseClient.create(this.uiLocale, (progress) => {
        this.seedProgress.set(progress);
        this.notification.report(progress.phase, progress.percent);
      }),
    );
    return this.worker;
  }

  private async call<T>(work: (api: DatabaseApi) => Promise<T>): Promise<T> {
    return work(await this.client());
  }

  private client(): Promise<DatabaseApi> {
    const desktop = window.electronAPI?.database;
    if (desktop !== undefined) {
      return Promise.resolve(desktop);
    }
    return this.workerClient();
  }
}
