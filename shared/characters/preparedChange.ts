import type { Character, ClassChoice, ClassOptions, SubclassChoice } from '../models/Character';
import type { PreparedChange, Ref } from '../models/ContentPack';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { visibleClassFeatures } from './creationReplacement';
import { emptyClassOptions } from './creationSources';
import { levelUpSpells } from './levelUp';
import {
  lockedSpells,
  optionsWithSubclassSpells,
  spellbookPicks,
  withPreparedPool,
  type SpellSelection,
} from './spells';

/** Changing prepared spells when a Long Rest ends. Each class states whether
 *  it may, and whether it changes one spell or any number. */

export interface PreparedChangeContext {
  character: Character;
  classes: ClassChoice[];
  options: Record<Ref, ClassOptions>;
}

export interface PreparedChangeView {
  /** The character's classes that change spells on a rest. */
  classes: { ref: Ref; label: string }[];
  classChoice: ClassChoice;
  level: number;
  subclass: SubclassChoice | undefined;
  options: ClassOptions;
  /** The refs the class's spellbook picks name. */
  book: Ref[];
  /** What the player cannot take away. */
  kept: Ref[];
  hint: string;
  /** Something is different from what is stored. */
  changed: boolean;
}

type RestChange = Exclude<PreparedChange, 'level_up'>;

const REST_CHANGES: Record<RestChange, 'one' | 'any'> = {
  long_rest_one: 'one',
  long_rest_any: 'any',
};

function restChange(change: PreparedChange | null | undefined): RestChange | null {
  if (change === 'long_rest_one' || change === 'long_rest_any') return change;
  return null;
}

export function canChangePrepared(sheet: SheetData): boolean {
  return sheet.classes.some((entry) => restChange(entry.preparedChange) !== null);
}

/** The character's classes that change spells on a rest, in its own order. */
export function restCasters(context: PreparedChangeContext): ClassChoice[] {
  return context.character.classes.flatMap((entry) =>
    context.classes.filter(
      (choice) => choice.ref === entry.class && restChange(choice.preparedChange) !== null,
    ),
  );
}

export function preparedChangeView(
  context: PreparedChangeContext,
  classRef: Ref,
  picked: SpellSelection,
  t: Translate,
): PreparedChangeView | null {
  const { character } = context;
  const casters = restCasters(context);
  const classChoice = casters.find((choice) => choice.ref === classRef);
  const entry = character.classes.find((row) => row.class === classRef);
  const change = restChange(classChoice?.preparedChange);
  if (classChoice === undefined || entry === undefined || change === null) return null;

  const subclass = classChoice.subclasses.find((choice) => choice.ref === entry.subclass);
  const features = visibleClassFeatures(classChoice, subclass ?? null, entry.level);
  const { replacedSpells } = levelUpSpells(character, classRef, picked);
  return {
    classes: casters.map((choice) => ({ ref: choice.ref, label: choice.name })),
    classChoice,
    level: entry.level,
    subclass,
    options: withPreparedPool(
      optionsWithSubclassSpells(context.options[classRef] ?? emptyClassOptions(), subclass),
      entry.level,
      (ref) => context.options[ref],
    ),
    book: spellbookPicks(character.featureChoices, features),
    kept: lockedSpells(character, classRef, REST_CHANGES[change], replacedSpells),
    hint: changeHint(change, classChoice, t),
    changed: casters.some((choice) => differs(character, choice.ref, picked)),
  };
}

function changeHint(change: RestChange, classChoice: ClassChoice, t: Translate): string {
  const values = { class: classChoice.name };
  if (change === 'long_rest_one') return t({ key: 'prepared.changeOne', values });
  return t({ key: 'prepared.changeAny', values });
}

function differs(character: Character, classRef: Ref, picked: SpellSelection): boolean {
  const { preparedSpells, replacedSpells } = levelUpSpells(character, classRef, picked);
  return preparedSpells.length > 0 || replacedSpells.length > 0;
}

/** The character with the picked spells. A spell that is no longer prepared
 *  stays in the spellbook it was copied into. */
export function applyPreparedChange(character: Character, picked: SpellSelection): Character {
  const inBook = character.spells.filter(
    (row) =>
      row.inSpellbook &&
      !picked.spells.some((entry) => entry.class === row.class && entry.spell === row.spell),
  );
  return {
    ...character,
    spells: [...picked.spells, ...inBook.map((row) => ({ ...row, prepared: false }))],
  };
}
