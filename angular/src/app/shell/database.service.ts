import { Injectable } from '@angular/core';

import type { DatabaseApi, PackImportResult } from '@/api/DatabaseApi';
import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { SheetCombatSave, SheetData } from '@/models/Sheet';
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
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { PackSummary } from '@/models/PackSummary';
import type { ImportTextOptions } from '@/packs/importPackText';
import type { PackRemoval } from '@/packs/removePack';

/**
 * The renderer's typed database client. Desktop answers through the preload;
 * mobile answers through a worker that owns shared/db, so the UI thread never
 * loads the data layer.
 */
@Injectable({ providedIn: 'root' })
export class DatabaseService implements DatabaseApi {
  private api?: Promise<DatabaseApi>;

  listAbilities(): Promise<Ability[]> {
    return this.call((api) => api.listAbilities());
  }

  listPacks(): Promise<PackSummary[]> {
    return this.call((api) => api.listPacks());
  }

  importPack(contents: string, options?: ImportTextOptions): Promise<PackImportResult> {
    return this.call((api) => api.importPack(contents, options));
  }

  exportPack(slug: string): Promise<string> {
    return this.call((api) => api.exportPack(slug));
  }

  removePack(slug: string): Promise<PackRemoval> {
    return this.call((api) => api.removePack(slug));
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

  saveCharacter(character: Character): Promise<string> {
    return this.call((api) => api.saveCharacter(character));
  }

  deleteCharacter(uuid: string): Promise<boolean> {
    return this.call((api) => api.deleteCharacter(uuid));
  }

  exportCharacter(uuid: string): Promise<string> {
    return this.call((api) => api.exportCharacter(uuid));
  }

  importCharacter(
    contents: string,
    options?: CharacterImportTextOptions,
  ): Promise<CharacterImportResult> {
    return this.call((api) => api.importCharacter(contents, options));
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

  private async call<T>(work: (api: DatabaseApi) => Promise<T>): Promise<T> {
    return work(await this.client());
  }

  private client(): Promise<DatabaseApi> {
    this.api ??= this.createClient();
    return this.api;
  }

  private async createClient(): Promise<DatabaseApi> {
    const desktop = window.electronAPI?.database;
    if (desktop !== undefined) {
      return desktop;
    }
    const { WorkerDatabaseClient } = await import('./database.worker.client');
    return WorkerDatabaseClient.create();
  }
}
