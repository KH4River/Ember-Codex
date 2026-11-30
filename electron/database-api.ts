import type { DatabaseApi, PackImportResult } from '../shared/api/DatabaseApi';
import type { CharacterImportResult } from '../shared/api/DatabaseApi';
import { createDatabaseApi } from '../shared/api/createDatabaseApi';
import type { DatabasePort } from '../shared/db/DatabasePort';
import type { Ability } from '../shared/models/Ability';
import type { Character, CharacterSummary, ClassChoice, ClassOptions, CreationContent, OriginChoices, PremadeChoice, SpeciesDetail } from '../shared/models/Character';
import type { Ref } from '../shared/models/ContentPack';
import type { SheetCombatSave, SheetData } from '../shared/models/Sheet';
import type { CharacterImportTextOptions } from '../shared/characters/importCharacterText';
import type { PackSummary } from '../shared/models/PackSummary';
import type { ImportTextOptions } from '../shared/packs/importPackText';
import type { ImportProgressHandler } from '../shared/packs/importPack';
import type { PackRemoval } from '../shared/packs/removePack';
import type { BundleRestoreResult } from '../shared/api/backupBundle';

/** The desktop implementation of the renderer contract. It runs in main, so
 *  no SQL, port or migration ever crosses into the webview. */
export class MainDatabaseApi implements DatabaseApi {
  private readonly api: DatabaseApi;

  constructor(port: DatabasePort) {
    this.api = createDatabaseApi(async () => port);
  }

  listAbilities(): Promise<Ability[]> {
    return this.api.listAbilities();
  }

  listPacks(): Promise<PackSummary[]> {
    return this.api.listPacks();
  }

  importPack(contents: string, options?: ImportTextOptions, onProgress?: ImportProgressHandler): Promise<PackImportResult> {
    return this.api.importPack(contents, options, onProgress);
  }

  exportPack(slug: string): Promise<string> {
    return this.api.exportPack(slug);
  }

  removePack(slug: string): Promise<PackRemoval> {
    return this.api.removePack(slug);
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

  saveCharacter(character: Character): Promise<string> {
    return this.api.saveCharacter(character);
  }

  deleteCharacter(uuid: string): Promise<boolean> {
    return this.api.deleteCharacter(uuid);
  }

  exportCharacter(uuid: string): Promise<string> {
    return this.api.exportCharacter(uuid);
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

  restoreBundle(contents: string): Promise<BundleRestoreResult> {
    return this.api.restoreBundle(contents);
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
