import type { ReviewKind } from './review';

/** How each kind of entry is corrected. */

export type Control =
  | 'text' | 'long' | 'number' | 'yesno' | 'choice' | 'choices' | 'features' | 'subclasses' | 'json';

export interface Field { path: string; control: Control; options?: (string | number)[] }

const field = (path: string, control: Control = 'text', options?: (string | number)[]): Field =>
  ({ path, control, ...(options && { options }) });

const ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
const ARMOUR = ['light', 'medium', 'heavy', 'shield'];
const WEAPONS = ['simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged'];
const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion',
  'necromancy', 'transmutation'];
const CASTERS = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard']
  .map((name) => `srd-5.2.1/${name}`);

const NAME = field('name');
const DESCRIPTION = field('description', 'long');

export const REVIEW_FIELDS: Record<ReviewKind, Field[]> = {
  classes: [NAME, field('hitDie', 'choice', [6, 8, 10, 12]), field('spellcastingAbility', 'choice', ABILITIES),
    field('castingProgression', 'choice', ['none', 'full', 'half', 'third', 'pact']),
    field('savingThrows', 'choices', ABILITIES), field('armourTypes', 'choices', ARMOUR),
    field('weaponCategories', 'choices', WEAPONS), field('skillChoice', 'json'), field('tools', 'json'),
    field('toolChoice', 'json'), field('masteryRequirements', 'json'), field('multiclassPrereqs', 'json'),
    field('multiclass', 'json'), field('attackCounts', 'json'), field('martialDieByLevel', 'json'),
    field('preparedChange', 'choice', ['level_up', 'long_rest_one', 'long_rest_any']), field('grants', 'json'),
    field('cantripCounts', 'json'), field('preparedCounts', 'json'), field('spellSlots', 'json'),
    field('startingEquipment', 'json'), field('features', 'features'), field('subclasses', 'subclasses')],
  species: [NAME, field('size', 'choice', ['tiny', 'small', 'medium', 'large']), field('speed', 'number'),
    field('features', 'features')],
  backgrounds: [NAME, field('abilities', 'choices', ABILITIES), field('originFeats', 'json'),
    field('skills', 'json'), field('tools', 'json'), field('startingEquipment', 'json'), DESCRIPTION],
  feats: [NAME, field('category', 'choice', ['origin', 'general', 'fighting_style', 'epic_boon']),
    field('minLevel', 'number'), field('repeatable', 'yesno'), field('prereqText'), DESCRIPTION],
  spells: [NAME, field('spellLevel', 'number'), field('school', 'choice', SCHOOLS), field('castingTime'),
    field('spellRange'), field('duration'), field('classes', 'choices', CASTERS),
    field('concentration', 'yesno'), field('ritual', 'yesno'), field('verbal', 'yesno'),
    field('somatic', 'yesno'), field('material', 'yesno'), field('materialCostCp', 'number'), DESCRIPTION],
  items: [NAME, field('weight', 'number'), field('costCp', 'number'), field('requiresAttunement', 'yesno'),
    field('isMagicalItem', 'yesno'),
    field('weapon.category', 'choice', WEAPONS), field('weapon.damageDice'), field('weapon.damageType'),
    field('weapon.masteryProperty', 'choice', ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex']),
    field('weapon.properties', 'choices', ['ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach',
      'thrown', 'two_handed', 'versatile']),
    field('armour.armourType', 'choice', ARMOUR), field('armour.baseAc', 'number'),
    field('armour.stealthDisadvantage', 'yesno'), DESCRIPTION],
  invocations: [NAME, field('minLevel', 'number'), field('repeatable', 'yesno'), DESCRIPTION],
  metamagics: [NAME, field('cost', 'number'), DESCRIPTION],
};

/** A weapon's fields are asked only of a weapon, and armour's only of armour. */
export function fieldsFor(kind: ReviewKind, entry: Record<string, unknown>): Field[] {
  return REVIEW_FIELDS[kind].filter(({ path }) => !path.includes('.') || entry[path.split('.')[0]!] !== undefined);
}

export function valueAt(entry: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((held, name) => (held as Record<string, unknown> | undefined)?.[name], entry);
}
