import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import { readSpellbook, readTraits } from './featureTraits';

const speeds = Array.from({ length: 20 }, (_, i) => (i < 5 ? '+10 ft.' : '+15 ft.'));
const context = {
  skills: ['arcana', 'animal-handling', 'history'], classSkills: ['srd-5.2.1/history'], columns: [{ name: 'Swift Wick', values: speeds }],
};
const feature = (description: string, more: Partial<PackFeature> = {}): PackFeature =>
  ({ key: 'lamplighter-swift-wick', name: 'Swift Wick', level: 2, description, ...more });
const read = (description: string) => readTraits(feature(description), context);

describe('readTraits', () => {
  it.each([
    ['While you aren’t wearing armor or wielding a Shield, your base Armor Class equals 10 plus your Dexterity and Wisdom modifiers.',
      { armourClass: { kind: 'formula', base: 10, abilities: ['DEX', 'WIS'], requiresNoShield: true } }],
    ['Your lamps are so bright that you have Advantage on Initiative rolls.', { rollModifiers: [{ scope: 'initiative', kind: 'advantage' }] }],
    ['Your attacks can score a Critical Hit on a roll of 19 or 20 on the d20.', { crit: { threshold: 19 } }],
    ['You gain proficiency in Wisdom and Charisma saving throws.', { saveProficiencies: ['WIS', 'CHA'] }],
    ['Your lamps grant you Blindsight with a range of 30 feet.', { senses: [{ kind: 'blindsight', rangeFeet: 30 }] }],
    ['You can take one of the following actions as a Bonus Action: Dash, Disengage, or Hide.', { actionOverrides:
      ['dash', 'disengage', 'hide'].map((action) => ({ action, activation: 'bonus_action' })) }],
    ['Your speed increases by 10 feet while you aren’t wearing Heavy armor.', { speeds: [{ kind: 'walk', speedDelta: 10 }] }],
    ['Your speed increases by 10 feet while you aren’t wearing armor. This bonus increases when you reach certain levels, as shown on the table.',
      { speeds: [{ kind: 'walk', speedDelta: 0, byLevel: [{ level: 2, speedDelta: 10 }, { level: 6, speedDelta: 15 }] }] }],
  ])('reads a lasting change: %s', (text, change) => {
    const { effects, unread } = read(text);
    expect(effects).toEqual([{ key: 'lamplighter-swift-wick-effect', name: 'Swift Wick', baseValue: 0, ...change }]);
    expect(unread).toBe(false);
  });

  it.each([
    ['You gain Expertise in two of your skill proficiencies of your choice. At Lamplighter level 9, you gain Expertise in two more of your skill proficiencies.',
      { key: 'expertise', kind: 'skill_expertise', choose: 2, counts: [{ level: 2, count: 2 }, { level: 9, count: 4 }] }],
    ['Choose one of the following skills in which you have proficiency: Animal Handling, or History. You have Expertise in the chosen skill.',
      { key: 'expertise', kind: 'skill_expertise', choose: 1, options: [{ skill: 'srd-5.2.1/animal-handling' }, { skill: 'srd-5.2.1/history' }] }],
    ['You know two languages of your choice.', { key: 'language', kind: 'language', choose: 2 }],
  ])('reads a pick: %s', (text, choice) => {
    expect(read(text)).toEqual({ choices: [choice], unread: false });
  });

  it.each([
    'Until the lamp goes out, you have Advantage on Initiative rolls while your speed increases by 10 feet.',
    'You have Resistance to Fire damage.',
    'Choose one of the following skills in which you have proficiency: Arcana, or Wicks. You have Expertise in the chosen skill.',
    'You learn one Wizard cantrip.',
    'You can take a Reaction to halve the attack’s damage against you.',
  ])('takes nothing from what it cannot read whole, and says so: %s', (text) => {
    expect(read(text)).toEqual({ unread: true });
  });

  it('leaves alone what the feature does to others', () => {
    expect(read('The target has the Blinded condition until the end of its next turn. It can’t take Reactions.')).toEqual({ unread: false });
  });
});

describe('readSpellbook', () => {
  const spellcasting = (description: string) => readSpellbook(feature(description, { name: 'Spellcasting', level: 1 }));

  it('counts the spells a spellbook holds at each level', () => {
    const { choices } = spellcasting('It starts with six level 1 Wizard spells of your choice. Whenever you gain a Wizard level after 1, add two Wizard spells of your choice to your spellbook.');
    expect(choices![0]).toMatchObject({ kind: 'spellbook', choose: 6 });
    expect(choices![0]!.counts![19]).toEqual({ level: 20, count: 44 });
  });

  it('says where it could not', () => {
    expect(spellcasting('Write spells in your spellbook.')).toEqual({ unread: true });
  });
});
