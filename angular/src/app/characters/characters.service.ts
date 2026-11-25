import { Injectable, inject } from '@angular/core';

import type {
  Character,
  CharacterSummary,
  ClassChoice,
  CreationContent,
  OriginChoices,
} from '@/models/Character';

import { DatabaseService } from '@/shell/database.service';

/** The character feature's entry point: the pages call this and nothing below
 *  it. The renderer never sees a port, a statement or a content id. */
@Injectable({ providedIn: 'root' })
export class CharactersService {
  private readonly database = inject(DatabaseService);

  list(): Promise<CharacterSummary[]> {
    return this.database.listCharacters();
  }

  load(uuid: string): Promise<Character | null> {
    return this.database.loadCharacter(uuid);
  }

  /** Returns the uuid that was written. */
  save(character: Character): Promise<string> {
    return this.database.saveCharacter(character);
  }

  remove(uuid: string): Promise<boolean> {
    return this.database.deleteCharacter(uuid);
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
}
