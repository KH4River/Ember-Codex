import { describe, expect, it } from 'vitest';

import { withRules } from './entryMechanics';
import type { DraftNote } from './types';

const SPELLS = [
  { name: 'Mage Armor', ref: 'srd-5.2.1/mage-armor' }, { name: 'False Life', ref: 'srd-5.2.1/false-life' },
  { name: 'Water Breathing', ref: 'srd-5.2.1/water-breathing' },
];

function read(kind: 'feats' | 'invocations' | 'metamagics', description: string, extra: object = {}) {
  const done = withRules(kind, { entry: { key: 'a', name: 'A', description, ...extra }, page: 1, status: 'good', notes: [] as DraftNote[] }, SPELLS);
  return { entry: done.entry as unknown as Record<string, unknown>, status: done.status, doubts: done.notes.map((one) => one.sentence) };
}
const effect = (change: object) => [{ key: 'a-effect', name: 'A', baseValue: 0, ...change }];
const abilities = (...named: string[]) => named.map((ability) => ({ ability }));

describe('withRules on a feat', () => {
  it.each([
    ['When you roll Initiative, you can add your Proficiency Bonus to the roll.',
      { rollModifiers: [{ scope: 'initiative', kind: 'proficiency' }] }],
    ['You gain a +2 bonus to attack rolls you make with Ranged weapons.',
      { rollModifiers: [{ scope: 'weapon_attack', kind: 'flat', amount: 2, weaponRange: 'ranged' }] }],
    ["While you're wearing Light, Medium, or Heavy armor, you gain a +1 bonus to Armor Class.",
      { armourClass: { kind: 'bonus', base: 1, requiresArmour: true } }],
    ['When you roll damage for an attack you make with a Melee weapon that you are holding with two hands, you can treat '
      + 'any 1 or 2 on a damage die as a 3. The weapon must have the Two-Handed or Versatile property to gain this benefit.',
      { weaponStyle: { twoHandedMinimum: 3 } }],
    ['When you make an extra attack as a result of using a weapon that has the Light property, you can add your ability '
      + "modifier to the damage of that attack if you aren't already adding it to the damage.",
      { weaponStyle: { offHandModifier: true } }],
    ["You've trained to deal particularly damaging strikes. Once per turn when you hit a target with a weapon, you can "
      + "roll the weapon's damage dice twice and use either roll against the target.",
      { rollModifiers: [{ scope: 'weapon_damage', kind: 'reroll_higher', limit: 'turn' }] }],
    ['Truesight. You have Truesight with a range of 60 feet.', { senses: [{ kind: 'truesight', rangeFeet: 60 }] }],
    ['Whenever you cast a spell with a level 1–4 spell slot, roll 1d4. If the number you roll is the same as the '
      + "slot's level, the slot isn't expended.", { traits: [{ kind: 'spell_recall' }] }],
    ['Your Speed increases by 10 feet.', { speeds: [{ kind: 'walk', speedDelta: 10 }] }],
  ])('reads %s', (text, change) => {
    const done = read('feats', text);
    expect(done.doubts).toEqual([]);
    expect(done.entry['effects']).toEqual(effect(change));
  });

  it('reads an ability increase with its cap', () => {
    const done = read('feats', 'You gain the following benefits. Ability Score Increase. Increase your Intelligence, '
      + 'Wisdom, or Charisma score by 1, to a maximum of 30.');
    expect(done.doubts).toEqual([]);
    expect(done.entry['choices']).toEqual([{
      key: 'ability', kind: 'ability', choose: 1, abilityBonus: 1, abilityMax: 30, options: abilities('INT', 'WIS', 'CHA'),
    }]);
  });

  it('reads picks of skills or tools and of cantrips', () => {
    expect(read('feats', 'You gain proficiency in any combination of three skills or tools of your choice.').entry['choices'])
      .toEqual([{ key: 'proficiencies', kind: 'skill_or_tool', choose: 3 }]);
    const cantrips = read('feats', 'You learn two Cleric cantrips of your choice. They count as Paladin spells for you, '
      + 'and Charisma is your spellcasting ability for them. Whenever you gain a Paladin level, you can replace one of '
      + 'these cantrips with another Cleric cantrip.');
    expect(cantrips.doubts).toEqual([]);
    expect(cantrips.entry['choices']).toEqual([{
      key: 'cantrips', kind: 'spell', choose: 2, spellClass: 'srd-5.2.1/cleric', minSpellLevel: 0, maxSpellLevel: 0,
      change: 'level_up',
    }]);
  });

  it('keeps what it read and names what it did not', () => {
    const done = read('feats', 'Your Speed increases by 10 feet. You gain wings.');
    expect(done.status).toBe('check');
    expect(done.doubts).toEqual(['You gain wings.']);
    expect(done.entry['effects']).toHaveLength(1);
  });

  it('doubts a sentence whose part a feat cannot hold', () => {
    expect(read('feats', 'You can cast Mage Armor without expending a spell slot.').status).toBe('check');
  });
});

describe('withRules on an invocation', () => {
  it('reads a spell cast at will, with its highest dice', () => {
    const done = read('invocations', 'You can cast False Life on yourself without expending a spell slot. When you cast '
      + "the spell with this feature, you don't roll the die for the Temporary Hit Points; you automatically get the "
      + 'highest number on the die.');
    expect(done.doubts).toEqual([]);
    expect(done.entry['freeSpells']).toEqual([{ spell: 'srd-5.2.1/false-life', interval: 'at_will', maximumDice: true }]);
  });

  it('reads a swim speed and one free cast a day', () => {
    const done = read('invocations', 'You can breathe underwater, and you gain a Swim Speed equal to your Speed. You can '
      + 'also cast Water Breathing once without expending a spell slot, regaining that use on a Long Rest.');
    expect(done.doubts).toEqual([]);
    expect(done.entry['effects']).toEqual(effect({ speeds: [{ kind: 'swim', speedDelta: 0 }] }));
    expect(done.entry['resources']).toEqual(
      [{ key: 'a', name: 'A', max: [{ kind: 'constant', amount: 1 }], recovery: [{ event: 'long_rest' }] }]);
    expect(done.entry['freeSpells']).toEqual([{ spell: 'srd-5.2.1/water-breathing', interval: 'long_rest', resource: 'a' }]);
  });

  it.each([
    ['You can see normally in Dim Light and Darkness—both magical and nonmagical—within 120 feet of yourself.',
      { senses: [{ kind: 'magical_darkness', rangeFeet: 120 }] }],
    ['You have Advantage on Constitution saving throws that you make to maintain Concentration.',
      { traits: [{ kind: 'concentration_advantage' }] }],
    ['You gain the Extra Attack feature for your pact weapon only, attacking twice with the weapon instead of once.',
      { traits: [{ kind: 'pact_weapon_attacks', amount: 2 }] }],
    ['The Extra Attack of your Thirsting Blade invocation confers two extra attacks rather than one.',
      { traits: [{ kind: 'pact_weapon_attacks', amount: 3 }] }],
  ])('reads %s', (text, change) => {
    expect(read('invocations', text).entry['effects']).toEqual(effect(change));
  });

  it('doubts a spell nothing knows', () => {
    expect(read('invocations', 'You can cast Moon Door without expending a spell slot.').status).toBe('check');
  });
});

describe('withRules on a metamagic', () => {
  it.each([
    ['When you cast a spell that has a casting time of an action, you can spend 2 Sorcery Points to change the casting '
      + 'time to a Bonus Action for this casting.', 2, { activation: 'bonus_action' }],
    ['When you cast a spell, you can spend 1 Sorcery Point to cast it without any Verbal, Somatic, or Material '
      + 'components, except Material components that are consumed by the spell or that have a cost specified in the spell.',
      1, { components: 'none' }],
    ['When you cast a spell that forces a creature to make a saving throw, you can spend 2 Sorcery Points to give one '
      + 'target of the spell Disadvantage on its saving throws against the spell.', 2, { saveMode: 'disadvantage' }],
    ["When you cast a spell that has a range of 5 feet or greater, you can spend 1 Sorcery Point to double the spell's "
      + "range. Or when you cast a spell that has a range of Touch, you can spend 1 Sorcery Point to make the spell's "
      + 'range 30 feet.', 1, { rangeMultiplier: 2 }],
    ['When you cast a spell that deals a type of damage from the following list, you can spend 1 Sorcery Point to change '
      + 'that damage type to one of the other listed types: Acid, Cold, Fire, Lightning, Poison, Thunder.', 1,
      { damageTypes: ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'] }],
    ['When you cast a spell, such as Charm Person, that can be cast with a higher-level spell slot to target an '
      + "additional creature, you can spend 1 Sorcery Point to increase the spell's effective level by 1.", 1, { targets: 2 }],
  ])('reads %s', (text, cost, cast) => {
    const done = read('metamagics', text, { cost });
    expect(done.doubts).toEqual([]);
    expect(done.entry['effect']).toEqual(cast);
  });

  it('doubts a price in the text that is not the one in the header', () => {
    expect(read('metamagics', 'When you cast a spell that has a casting time of an action, you can spend 2 Sorcery Points '
      + 'to change the casting time to a Bonus Action for this casting.', { cost: 1 }).status).toBe('check');
  });
});

describe('withRules on text that repeats or overreaches', () => {
  it.each([
    ['feats', 'Your Speed increases by 10 feet. Your Speed increases by 5 feet.'],
    ['invocations', 'You have Advantage on Constitution saving throws that you make to maintain Concentration. '
      + 'You have Advantage on Constitution saving throws that you make to maintain Concentration.'],
    ['invocations', 'You gain the Extra Attack feature for your pact weapon only, attacking twice with the weapon instead '
      + 'of once. The Extra Attack of your Thirsting Blade invocation confers two extra attacks rather than one.'],
  ] as const)('leaves two rows of one kind in doubt: %s %s', (kind, text) => {
    const done = read(kind, text);
    expect(done.status).toBe('check');
    expect(done.entry['effects']).toBeUndefined();
    expect(done.doubts).toHaveLength(2);
  });

  it('gives a cantrip swap only where the text does', () => {
    const picks = read('feats', 'You learn two Wizard cantrips of your choice.').entry['choices'] as object[];
    expect(picks[0]).not.toHaveProperty('change');
  });

  it.each([
    'You learn two Druid cantrips of your choice. Whenever you gain a Ranger level, you can replace one of these cantrips '
      + 'with another Cleric cantrip.',
    'You learn two Cleric cantrips of your choice. They count as Paladin spells for you, and Wisdom is your spellcasting '
      + 'ability for them.',
  ])('doubts a sentence that does not fit its picks: %s', (text) => {
    expect(read('feats', text).status).toBe('check');
  });
});
