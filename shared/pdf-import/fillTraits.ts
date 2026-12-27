import type { AbilityCode, ArmourType, PackClass, WeaponCategory } from '../models/ContentPack';
import { grade } from './grade';
import { squeeze } from './prose';
import type { DraftClass, DraftNote } from './types';

/** What to put to a model, whoever runs it: the reply must follow `schema`. */
export interface Question { system: string; user: string; schema: object }

export interface TraitAnswer {
  hitDie?: number;
  savingThrows?: string[];
  skillCount?: number;
  skills?: string[];
  armour?: string[];
  weapons?: string[];
}

const ABILITIES: Record<AbilityCode, string> = {
  STR: 'strength', DEX: 'dexterity', CON: 'constitution', INT: 'intelligence', WIS: 'wisdom', CHA: 'charisma',
};
const WEAPONS: Record<string, WeaponCategory[]> = {
  simple: ['simple_melee', 'simple_ranged'], martial: ['martial_melee', 'martial_ranged'],
};

export function traitQuestion(draft: DraftClass, skills: string[]): Question {
  const list = (values: string[]) => ({ type: 'array', items: { type: 'string', enum: values } });
  const properties = {
    hitDie: { type: 'integer', enum: [6, 8, 10, 12] },
    savingThrows: list(Object.keys(ABILITIES)),
    skillCount: { type: 'integer' },
    skills: list(skills),
    armour: list(['light', 'medium', 'heavy', 'shield']),
    weapons: list(Object.keys(WEAPONS)),
  };
  return {
    system: 'You read the core traits table of a game class from text recognised from a scanned page. '
      + 'Answer only from the text. Ignore recognition errors.',
    user: `Class: ${draft.class.name}\n\n${draft.traitsText}`,
    schema: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties },
  };
}

/** Takes from a model's answer only the fields the reader missed, and of those
 *  only values the text itself holds. */
export function fillTraits(draft: DraftClass, answer: TraitAnswer): DraftClass {
  const text = squeeze(draft.traitsText);
  const written = (word: string) => text.includes(word.replace(/-/g, ''));
  const values: DraftClass['class'] = { ...draft.class };
  const notes: DraftNote[] = draft.notes.map((note) => {
    if (note.kind !== 'not-found' || !fill(values, note.field, answer, written)) {
      return note;
    }
    return { kind: 'model-filled', field: note.field };
  });
  return { ...draft, class: values, notes, status: grade(notes) };
}

/** True where the answer held a value for the field that the text bears out. */
function fill(
  values: DraftClass['class'], field: string, answer: TraitAnswer, written: (word: string) => boolean,
): boolean {
  if (field === 'hitDie') {
    const die = answer.hitDie ?? 0;
    if (!written(`d${die}`) && !written(`dl${die - 10}`) && !written(`dl${die % 10}`)) {
      return false;
    }
    values.hitDie = die as PackClass['hitDie'];
    return true;
  }
  if (field === 'savingThrows') {
    const found = ((answer.savingThrows ?? []) as AbilityCode[]).filter((code) => written(ABILITIES[code]));
    if (found.length !== 2) {
      return false;
    }
    values.savingThrows = found;
    return true;
  }
  if (field === 'skillChoice') {
    const found = (answer.skills ?? []).filter(written);
    if (found.length === 0 || !answer.skillCount) {
      return false;
    }
    values.skillChoice = { choose: answer.skillCount, from: found.map((skill) => `srd-5.2.1/${skill}`) };
    return true;
  }
  if (field === 'armourTypes') {
    const found = ((answer.armour ?? []) as ArmourType[]).filter(written);
    if (found.length === 0) {
      return false;
    }
    values.armourTypes = found;
    return true;
  }
  if (field === 'weaponCategories') {
    const found = (answer.weapons ?? []).filter(written).flatMap((kind) => WEAPONS[kind] ?? []);
    if (found.length === 0) {
      return false;
    }
    values.weaponCategories = found;
    return true;
  }
  return false;
}
