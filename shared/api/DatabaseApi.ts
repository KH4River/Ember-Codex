import type { Ability } from '../models/Ability';
import type {
  Character,
  CharacterSummary,
  ClassChoice,
  ClassOptions,
  CreationContent,
  OriginChoices,
  PremadeChoice,
  SpeciesDetail,
} from '../models/Character';
import type { SheetCombatSave, SheetData } from '../models/Sheet';
import type { Ref } from '../models/ContentPack';
import type { Locale } from '../i18n/messages';
import type { Accent, Scheme } from '../models/Theme';
import type {
  CharacterImportOutcome,
  CharacterImportTextOptions,
} from '../characters/importCharacterText';
import type { PackSummary } from '../models/PackSummary';
import type { CustomItemInput, ItemFormOptions } from '../models/CustomItem';
import type { CustomItemResult } from '../characters/customItems';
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
} from '../models/Authoring';
import type { AdvantagePreference, RollKind } from '../models/Advantage';
import type { AppSettings } from '../models/AppSettings';
import type { ImportProgressHandler } from '../packs/importPack';
import type { ImportTextOptions, PackImportOutcome } from '../packs/importPackText';
import type { PackRemoval } from '../packs/removePack';
import type { TranslationResult } from '../packs/translation';
import type { ContentLanguageResult } from '../srd/contentLanguage';
import type { BundleRestoreResult } from './backupBundle';

/**
 * The whole database surface a renderer may see. Electron answers it from the
 * main process; the renderer never receives a port, a statement or a migration.
 */
export interface DatabaseApi {
  listAbilities(): Promise<Ability[]>;
  /** The settings the database stores, so another device and a backup can
   *  carry them. */
  getSettings(): Promise<AppSettings>;
  /** Records the UI language the renderer chose. The renderer's own storage is
   *  the fast path; this is the copy that travels. */
  setUiLocale(locale: Locale): Promise<void>;
  /** Records the page brightness the renderer chose, for the same reason. */
  setUiScheme(scheme: Scheme): Promise<void>;
  /** Records the accent the renderer chose, for the same reason. */
  setUiAccent(accent: Accent): Promise<void>;
  /** The app default for one kind of d20 roll. */
  setRollPreference(kind: RollKind, preference: AdvantagePreference): Promise<void>;
  listPacks(): Promise<PackSummary[]>;
  importPack(
    contents: string,
    options?: ImportTextOptions,
    onProgress?: ImportProgressHandler,
  ): Promise<PackImportResult>;
  exportPack(slug: string, locale?: Locale): Promise<string>;
  /** Installs a translation file over the rows of the pack it names. `locale`
   *  only chooses the language of a refusal. */
  importTranslation(contents: string, locale?: Locale): Promise<TranslationResult>;
  /** Puts the bundled SRD in `locale`'s edition. Matches `app_setting.ui_locale`
   *  at boot and follows a language switch in the running app. */
  applyContentLanguage(locale: Locale): Promise<ContentLanguageResult>;
  /** `locale` only chooses the language of a refusal, like
   *  `saveCharacter`; the import's own diagnostics ride in `options.locale`. */
  removePack(slug: string, locale?: Locale): Promise<PackRemoval>;
  listCharacters(): Promise<CharacterSummary[]>;
  /** Null when no character has that uuid. */
  loadCharacter(uuid: string): Promise<Character | null>;
  /** Content plus mutable state for the sheet. */
  loadSheet(uuid: string): Promise<SheetData | null>;
  /** Writes the mutable sheet state in one transaction. */
  saveCombatState(uuid: string, state: SheetCombatSave): Promise<void>;
  /** Writes the character and returns its uuid. `locale` only chooses the
   *  language of a refusal. */
  saveCharacter(character: Character, locale?: Locale): Promise<string>;
  /** Writes an item the player typed into the custom-items source and returns
   *  its ref. `locale` only chooses the language of a refusal. */
  createCustomItem(input: CustomItemInput, locale?: Locale): Promise<CustomItemResult>;
  /** The closed vocabulary the item form offers, read from the seeded tables. */
  listItemFormOptions(): Promise<ItemFormOptions>;
  /** Every installed entry a player can open or copy. */
  listPackEntries(): Promise<PackEntrySummary[]>;
  /** One entry as a form edits it, or null when it is gone. A copy gets keys
   *  of its own, so it never replaces the original. */
  loadPackEntry<K extends ContentKind>(
    kind: K,
    ref: Ref,
    copy: boolean,
  ): Promise<ContentEntries[K] | null>;
  /** The vocabulary and the installed rows the forms offer. */
  listAuthoringOptions(): Promise<AuthoringOptions>;
  /** `locale` names the pack's language, and the language of a refusal. */
  createPack(details: PackDetails, locale?: Locale): Promise<SavePackResult>;
  editPack(slug: string, details: PackDetails, locale?: Locale): Promise<SavePackResult>;
  /** Writes the entry into one of the player's packs, or into one made with
   *  it, and returns its ref. */
  savePackEntry(request: SaveEntryRequest, locale?: Locale): Promise<SaveEntryResult>;
  /** Refused, naming who, while a character or another pack uses the entry. */
  deletePackEntry(kind: ContentKind, ref: Ref, locale?: Locale): Promise<DeleteEntryResult>;
  deleteCharacter(uuid: string): Promise<boolean>;
  /** The character file as text. `locale` only chooses the language of a
   *  refusal. */
  exportCharacter(uuid: string, locale?: Locale): Promise<string>;
  importCharacter(
    contents: string,
    options?: CharacterImportTextOptions,
  ): Promise<CharacterImportResult>;
  /** Every character and every installed pack as one JSON bundle. */
  exportBundle(): Promise<string>;
  /** Restores a bundle through the same importers the single-item files use. */
  restoreBundle(
    contents: string,
    locale?: Locale,
    onProgress?: ImportProgressHandler,
  ): Promise<BundleRestoreResult>;
  listOrigins(): Promise<OriginChoices>;
  listClasses(): Promise<ClassChoice[]>;
  listCreationContent(): Promise<CreationContent>;
  /** Level-1 starting characters supplied by installed packs. */
  listPremades(): Promise<PremadeChoice[]>;
  /** Feats, spells and mastery-eligible weapons for one chosen class. */
  listClassOptions(classRef: Ref): Promise<ClassOptions>;
  /** The species' traits, granted spells and languages, or null when the pack
   *  that owns it is no longer installed. */
  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null>;
  sqliteVersion(): Promise<string>;
}

/** A thrown error loses its class and its list across IPC, so a refusal comes
 *  back as data the renderer can render without knowing the importer. */
export type PackImportResult =
  | { status: 'ok'; outcome: PackImportOutcome }
  | { status: 'invalid'; problems: string[] }
  | { status: 'blocked'; blockers: string[] };

/** The same mapping for a character file: a thrown refusal becomes data the
 *  renderer can render without knowing the importer. */
export type CharacterImportResult =
  | { status: 'ok'; outcome: CharacterImportOutcome }
  | { status: 'invalid'; problems: string[] }
  | { status: 'blocked'; blockers: string[] };
