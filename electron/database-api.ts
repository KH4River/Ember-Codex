import type { AdvantagePreference, RollKind } from '../shared/models/Advantage';
import type { DatabaseApi, PackImportResult } from '../shared/api/DatabaseApi';
import type { CharacterImportResult } from '../shared/api/DatabaseApi';
import { createDatabaseApi } from '../shared/api/createDatabaseApi';
import { scheduleDatabaseCalls } from '../shared/api/scheduleDatabaseCalls';
import type { DatabasePort } from '../shared/db/DatabasePort';
import type { Ability } from '../shared/models/Ability';
import type { Character, CharacterSummary, ClassChoice, ClassOptions, CreationContent, OriginChoices, PremadeChoice, SpeciesDetail } from '../shared/models/Character';
import type { AppSettings } from '../shared/models/AppSettings';
import type { Ref } from '../shared/models/ContentPack';
import type { SheetCombatSave, SheetData } from '../shared/models/Sheet';
import type { CharacterImportTextOptions } from '../shared/characters/importCharacterText';
import type { Locale } from '../shared/i18n/messages';
import type { Accent, Scheme } from '../shared/models/Theme';
import type { PackSummary } from '../shared/models/PackSummary';
import type { ImportTextOptions } from '../shared/packs/importPackText';
import type { ImportProgressHandler } from '../shared/packs/importPack';
import type { PackRemoval } from '../shared/packs/removePack';
import type { TranslationResult } from '../shared/packs/translation';
import type { ContentLanguageResult } from '../shared/srd/contentLanguage';
import type { BundleRestoreResult } from '../shared/api/backupBundle';
import type { CustomItemInput, ItemFormOptions } from '../shared/models/CustomItem';
import type { CustomItemResult } from '../shared/characters/customItems';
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
} from '../shared/models/Authoring';

/** The desktop implementation of the renderer contract. It runs in main, so
 *  no SQL, port or migration ever crosses into the webview. */
export class MainDatabaseApi implements DatabaseApi {
  private readonly api: DatabaseApi;

  constructor(writer: DatabasePort, reader = writer, bulk = writer) {
    this.api = scheduleDatabaseCalls(
      createDatabaseApi(
        async () => writer,
        async () => reader,
        async () => bulk,
      ),
      { separateConnections: reader !== writer },
    );
  }

  listAbilities(): Promise<Ability[]> {
    return this.api.listAbilities();
  }

  getSettings(): Promise<AppSettings> {
    return this.api.getSettings();
  }

  setUiLocale(locale: Locale): Promise<void> {
    return this.api.setUiLocale(locale);
  }

  setUiScheme(scheme: Scheme): Promise<void> {
    return this.api.setUiScheme(scheme);
  }

  setUiAccent(accent: Accent): Promise<void> {
    return this.api.setUiAccent(accent);
  }

  setRollPreference(kind: RollKind, preference: AdvantagePreference): Promise<void> {
    return this.api.setRollPreference(kind, preference);
  }

  listPacks(): Promise<PackSummary[]> {
    return this.api.listPacks();
  }

  importPack(contents: string, options?: ImportTextOptions, onProgress?: ImportProgressHandler): Promise<PackImportResult> {
    return this.api.importPack(contents, options, onProgress);
  }

  exportPack(slug: string, locale?: Locale): Promise<string> {
    return this.api.exportPack(slug, locale);
  }

  importTranslation(contents: string, locale?: Locale): Promise<TranslationResult> {
    return this.api.importTranslation(contents, locale);
  }

  applyContentLanguage(locale: Locale): Promise<ContentLanguageResult> {
    return this.api.applyContentLanguage(locale);
  }

  removePack(slug: string, locale?: Locale): Promise<PackRemoval> {
    return this.api.removePack(slug, locale);
  }

  listCharacters(): Promise<CharacterSummary[]> {
    return this.api.listCharacters();
  }

  loadCharacter(uuid: string): Promise<Character | null> {
    return this.api.loadCharacter(uuid);
  }

  loadSheet(uuid: string): Promise<SheetData | null> {
    return this.api.loadSheet(uuid);
  }

  saveCombatState(uuid: string, state: SheetCombatSave): Promise<void> {
    return this.api.saveCombatState(uuid, state);
  }

  saveCharacter(character: Character, locale?: Locale): Promise<string> {
    return this.api.saveCharacter(character, locale);
  }

  createCustomItem(input: CustomItemInput, locale?: Locale): Promise<CustomItemResult> {
    return this.api.createCustomItem(input, locale);
  }

  listItemFormOptions(): Promise<ItemFormOptions> {
    return this.api.listItemFormOptions();
  }

  listPackEntries(): Promise<PackEntrySummary[]> {
    return this.api.listPackEntries();
  }

  loadPackEntry<K extends ContentKind>(
    kind: K,
    ref: Ref,
    copy: boolean,
  ): Promise<ContentEntries[K] | null> {
    return this.api.loadPackEntry(kind, ref, copy);
  }

  listAuthoringOptions(): Promise<AuthoringOptions> {
    return this.api.listAuthoringOptions();
  }

  createPack(details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.api.createPack(details, locale);
  }

  editPack(slug: string, details: PackDetails, locale?: Locale): Promise<SavePackResult> {
    return this.api.editPack(slug, details, locale);
  }

  savePackEntry(request: SaveEntryRequest, locale?: Locale): Promise<SaveEntryResult> {
    return this.api.savePackEntry(request, locale);
  }

  deletePackEntry(kind: ContentKind, ref: Ref, locale?: Locale): Promise<DeleteEntryResult> {
    return this.api.deletePackEntry(kind, ref, locale);
  }

  deleteCharacter(uuid: string): Promise<boolean> {
    return this.api.deleteCharacter(uuid);
  }

  exportCharacter(uuid: string, locale?: Locale): Promise<string> {
    return this.api.exportCharacter(uuid, locale);
  }

  importCharacter(
    contents: string,
    options?: CharacterImportTextOptions,
  ): Promise<CharacterImportResult> {
    return this.api.importCharacter(contents, options);
  }

  exportBundle(): Promise<string> {
    return this.api.exportBundle();
  }

  restoreBundle(contents: string, locale?: Locale): Promise<BundleRestoreResult> {
    return this.api.restoreBundle(contents, locale);
  }

  listOrigins(): Promise<OriginChoices> {
    return this.api.listOrigins();
  }

  listClasses(): Promise<ClassChoice[]> {
    return this.api.listClasses();
  }

  listCreationContent(): Promise<CreationContent> {
    return this.api.listCreationContent();
  }

  listPremades(): Promise<PremadeChoice[]> {
    return this.api.listPremades();
  }

  listClassOptions(classRef: Ref): Promise<ClassOptions> {
    return this.api.listClassOptions(classRef);
  }

  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null> {
    return this.api.getSpeciesDetail(speciesRef);
  }

  sqliteVersion(): Promise<string> {
    return this.api.sqliteVersion();
  }
}
