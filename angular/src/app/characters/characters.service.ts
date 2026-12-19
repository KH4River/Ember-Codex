import { Injectable, inject } from '@angular/core';

import type {
  Character,
  ClassChoice,
  ClassOptions,
  CreationContent,
  OriginChoices,
  PremadeChoice,
  SpeciesDetail,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';
import type { AppSettings } from '@/models/AppSettings';
import type { SheetCombatSave, SheetData } from '@/models/Sheet';

import { DatabaseService } from '@/shell/database.service';
import { LocaleService } from '@/locale/locale.service';

/** The character feature's entry point: the pages call this and nothing below
 *  it. The renderer never sees a port, a statement or a content id. */
@Injectable({ providedIn: 'root' })
export class CharactersService {
  private readonly database = inject(DatabaseService);
  private readonly locale = inject(LocaleService);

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

  /** The names the sheet store calls to change the portrait. */
  loadCharacter(uuid: string): Promise<Character | null> {
    return this.load(uuid);
  }

  saveCharacter(character: Character): Promise<string> {
    return this.save(character);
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
