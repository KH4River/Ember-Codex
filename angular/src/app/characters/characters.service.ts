import { Injectable, inject } from '@angular/core';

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
import type { CharacterImportResult } from '@/api/DatabaseApi';
import type { CharacterImportTextOptions } from '@/characters/importCharacterText';
import type { AppSettings } from '@/models/AppSettings';
import type { SheetCombatSave, SheetData } from '@/models/Sheet';

import { DatabaseService } from '@/shell/database.service';
import { JsonFilesService } from '@/shell/json-files.service';
import { LocaleService } from '@/locale/locale.service';

/** The character feature's entry point: the pages call this and nothing below
 *  it. The renderer never sees a port, a statement or a content id. */
@Injectable({ providedIn: 'root' })
export class CharactersService {
  private readonly database = inject(DatabaseService);
  private readonly files = inject(JsonFilesService);
  private readonly locale = inject(LocaleService);

  list(): Promise<CharacterSummary[]> {
    return this.database.listCharacters();
  }

  load(uuid: string): Promise<Character | null> {
    return this.database.loadCharacter(uuid);
  }

  loadSheet(uuid: string): Promise<SheetData | null> {
    return this.database.loadSheet(uuid);
  }

  saveCombatState(uuid: string, state: SheetCombatSave): Promise<void> {
    return this.database.saveCombatState(uuid, state);
  }

  /** The sheet reads the app's roll habits with the character. */
  getSettings(): Promise<AppSettings> {
    return this.database.getSettings();
  }

  /** Returns the uuid that was written. */
  save(character: Character): Promise<string> {
    return this.database.saveCharacter(character, this.locale.locale());
  }

  remove(uuid: string): Promise<boolean> {
    return this.database.deleteCharacter(uuid);
  }

  /** Writes the character file through the platform's save/share path. A
   *  dismissed picker is false, not a failure. */
  async export(uuid: string, name: string): Promise<boolean> {
    const contents = await this.database.exportCharacter(uuid, this.locale.locale());
    return this.files.saveJson(contents, characterFileName(name));
  }

  import(contents: string, options: CharacterImportTextOptions = {}): Promise<CharacterImportResult> {
    return this.database.importCharacter(contents, {
      ...options,
      locale: this.locale.locale(),
    });
  }

  /** Null means the user cancelled the picker. */
  async importPicked(
    options: CharacterImportTextOptions = {},
  ): Promise<CharacterImportResult | null> {
    const opened = await this.files.openJson();
    if (opened === null) {
      return null;
    }
    return this.import(opened.contents, options);
  }

  /** Species, variants and backgrounds available to a new character. */
  listOrigins(): Promise<OriginChoices> {
    return this.database.listOrigins();
  }

  /** Classes, their hit die and their subclasses. */
  listClasses(): Promise<ClassChoice[]> {
    return this.database.listClasses();
  }

  /** Skills, tools, items, conditions and the background pools. */
  listCreationContent(): Promise<CreationContent> {
    return this.database.listCreationContent();
  }

  /** Level-1 starting characters supplied by installed packs. */
  listPremades(): Promise<PremadeChoice[]> {
    return this.database.listPremades();
  }

  /** Feats, spells and mastery-eligible weapons for one class. */
  listClassOptions(classRef: Ref): Promise<ClassOptions> {
    return this.database.listClassOptions(classRef);
  }

  /** Traits, granted spells and languages for one species. */
  getSpeciesDetail(speciesRef: Ref): Promise<SpeciesDetail | null> {
    return this.database.getSpeciesDetail(speciesRef);
  }
}

/** A name is not a path: anything it cannot hold becomes `_`. */
export function characterFileName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_').trim();
  if (safe === '' || safe === '_') return 'character.json';
  return `${safe}.json`;
}
