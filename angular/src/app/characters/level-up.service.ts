import { Injectable, inject } from '@angular/core';

import type {
  Character,
  ClassChoice,
  ClassOptions,
  SubclassChoice,
} from '@/models/Character';
import type { Ref } from '@/models/ContentPack';
import {
  applyLevelUp,
  planLevelUp,
  type LevelUpPlan,
  type LevelUpSelection,
} from '@/characters/levelUp';

import { LocaleService } from '../locale/locale.service';
import { CharactersService } from './characters.service';

/** What the level-up page needs once: the stored character, every class the
 *  pack installs and the pools for the classes the character already has. */
export interface LevelUpContext {
  character: Character;
  classes: ClassChoice[];
  options: Record<string, ClassOptions>;
}

/** The page's controller. It composes the character service and the shared
 *  level-up rules, and writes through `saveCharacter` with no SQL here. */
@Injectable({ providedIn: 'root' })
export class LevelUpService {
  private readonly characters = inject(CharactersService);
  private readonly locale = inject(LocaleService);

  async load(uuid: string): Promise<LevelUpContext | null> {
    const character = await this.characters.load(uuid);
    if (character === null) return null;
    const classes = await this.characters.listClasses();
    const options: Record<string, ClassOptions> = {};
    await Promise.all(
      character.classes.map(async (entry) => {
        options[entry.class] = await this.characters.listClassOptions(entry.class);
      }),
    );
    return { character, classes, options };
  }

  /** Null when the content for the class is no longer installed. */
  plan(
    context: LevelUpContext,
    classRef: Ref,
    subclassRef: Ref | null,
  ): LevelUpPlan | null {
    const classChoice = context.classes.find((entry) => entry.ref === classRef);
    if (classChoice === undefined) return null;
    const entry = context.character.classes.find((candidate) => candidate.class === classRef);
    const chosen = subclassRef ?? entry?.subclass ?? null;
    const subclass = subclassFor(classChoice, chosen);
    const options = context.options[classRef] ?? emptyClassOptions();
    return planLevelUp(
      context.character,
      classChoice,
      subclass,
      options,
      context.classes,
      (message) => this.locale.t(message),
    );
  }

  /** The shared rules build the character; the service only writes it. */
  async save(
    context: LevelUpContext,
    plan: LevelUpPlan,
    selection: LevelUpSelection,
  ): Promise<string> {
    return this.characters.save(
      applyLevelUp(context.character, plan, selection, (message) => this.locale.t(message)),
    );
  }

  /** The snapshot is a whole character file, so the ordinary replace path
   *  rebuilds every row and clears the level history. */
  undo(snapshot: Character): Promise<string> {
    return this.characters.save(snapshot);
  }
}

function subclassFor(classChoice: ClassChoice, ref: Ref | null): SubclassChoice | null {
  if (ref === null) return null;
  return classChoice.subclasses.find((entry) => entry.ref === ref) ?? null;
}

function emptyClassOptions(): ClassOptions {
  return { feats: [], spells: [], weapons: [], invocations: [] };
}
