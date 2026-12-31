import { describe, expect, it } from 'vitest';

import type { PackEffect, PackFeature, PackSpecies } from '../models/ContentPack';
import { withMechanics } from './speciesMechanics';
import type { DraftEntry } from './types';

function read(description: string): { feature: PackFeature; effects?: PackEffect[]; status: string; doubts: string[] } {
  const feature = { key: 'a-b', name: 'B', level: null, description };
  const draft: DraftEntry<PackSpecies> = {
    entry: { key: 'a', name: 'A', size: 'medium', speed: 30, features: [feature] }, page: 1, status: 'good', notes: [],
  };
  const done = withMechanics(draft);
  return { feature: done.entry.features![0]!, effects: done.effects, status: done.status, doubts: done.notes.map((one) => one.detail!) };
}

const ability = (name: string) => ({ scope: 'save', kind: 'advantage', ability: name });
const once = [{ kind: 'constant', amount: 1 }];
const byBonus = [{ kind: 'proficiency_bonus' }];
const cost = [{ kind: 'resource', resource: 'a-b', amount: 1 }];

describe('withMechanics', () => {
  it.each([
    ['You have Darkvision with a range of 120 feet.', { senses: [{ kind: 'darkvision', rangeFeet: 120 }] }],
    ['You have Resistance to Poison damage.', { damageModifiers: [{ damageType: 'poison', relation: 'resistant' }] }],
    ['Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.', { hpMaxPerLevel: 1 }],
    ['You have Advantage on Intelligence, Wisdom, and Charisma saving throws.',
      { rollModifiers: [ability('INT'), ability('WIS'), ability('CHA')] }],
    ['When you roll a 1 on the d20 of a D20 Test, you can reroll the die, and you must use the new roll.',
      { traits: [{ kind: 'reroll_ones' }] }],
    ['You gain Heroic Inspiration whenever you finish a Long Rest.', { traits: [{ kind: 'long_rest_inspiration' }] }],
  ])('reads %s', (text, effect) => {
    const done = read(text);
    expect(done.status).toBe('good');
    expect(done.feature.effects).toEqual([{ key: 'a-b-effect', name: 'B', baseValue: 0, ...effect }]);
  });

  it.each([
    'While raging, you have Resistance to Poison damage.',
    'Your Hit Point maximum increases by 2, and it increases by 1 again whenever you gain a level.',
    'You have proficiency in the Insight, Perceptian, or Survival skill.',
    'You can take the Dash action as a Bonus Action.',
  ])('doubts %s', (text) => {
    const done = read(text);
    expect(done.status).toBe('check');
    expect(done.doubts).toEqual([`B: ${text}`]);
    expect(done.feature.effects).toBeUndefined();
  });

  it('reads a pick among named skills', () => {
    expect(read('You have proficiency in the Insight, Performance, or Survival skill.').feature.choices).toEqual([{
      key: 'skill', kind: 'skill', choose: 1,
      options: [{ skill: 'srd-5.2.1/insight' }, { skill: 'srd-5.2.1/performance' }, { skill: 'srd-5.2.1/survival' }],
    }]);
  });

  it('reads a free pick of a skill and of an Origin feat', () => {
    expect(read('You gain proficiency in one skill of your choice.').feature.choices)
      .toEqual([{ key: 'skill', kind: 'skill', choose: 1 }]);
    const feat = read('You gain an Origin feat of your choice (see "Feats"). Skilled is recommended.');
    expect(feat.status).toBe('good');
    expect(feat.feature.choices).toEqual([{ key: 'origin-feat', kind: 'origin_feat', choose: 1 }]);
  });

  it('reads an action limited by uses that return on either rest', () => {
    const done = read('You can take the Dash action as a Bonus Action. When you do so, you gain a number of Temporary Hit '
      + 'Points equal to your Proficiency Bonus. You can use this trait a number of times equal to your Proficiency '
      + 'Bonus, and you regain all expended uses when you finish a Short or Long Rest.');
    expect(done.status).toBe('good');
    expect(done.feature.resources).toEqual(
      [{ key: 'a-b', name: 'B', max: byBonus, recovery: [{ event: 'short_rest' }, { event: 'long_rest' }] }]);
    expect(done.feature.actions).toEqual([{
      key: 'a-b', name: 'B', activation: 'bonus_action', note: 'Take the Dash action.', costs: cost,
      steps: [{ kind: 'heal', dice: '0', temporary: true, target: 'self', bonus: { kind: 'proficiency_bonus' } }],
    }]);
  });

  it('reads a use kept for when the character drops', () => {
    const done = read('When you are reduced to 0 Hit Points but not killed outright, you can drop to 1 Hit Point instead. '
      + "Once you use this trait, you can't do so again until you finish a Long Rest.");
    expect(done.status).toBe('good');
    expect(done.feature.resources).toEqual([{ key: 'a-b', name: 'B', max: once, recovery: [{ event: 'long_rest' }] }]);
    expect(done.feature.actions).toEqual([{
      key: 'a-b', name: 'B', activation: 'free', whenDown: true, costs: cost,
      steps: [{ kind: 'heal', dice: '1', target: 'self' }],
    }]);
  });

  it('reads an action that lasts some minutes', () => {
    const done = read('As a Bonus Action, you gain Tremorsense with a range of 60 feet for 10 minutes. You must be on a '
      + 'stone surface or touching a stone surface to use this Tremorsense. The stone can be natural or worked. You can '
      + 'use this Bonus Action a number of times equal to your Proficiency Bonus, and you regain all expended uses when '
      + 'you finish a Long Rest.');
    expect(done.status).toBe('good');
    expect(done.feature.actions).toEqual([{
      key: 'a-b', name: 'B', activation: 'bonus_action', costs: cost,
      steps: [{ kind: 'apply_effect', effect: 'a-b', duration: { kind: 'minutes', amount: 10, expiresOn: 'turn_end' } }],
    }]);
    // What it grants holds only while open, so it is the pack's own effect and not the trait's.
    expect(done.feature.effects).toBeUndefined();
    expect(done.effects).toEqual([{ key: 'a-b', name: 'B', baseValue: 0, senses: [{ kind: 'tremorsense', rangeFeet: 60 }] }]);
  });
});

describe('withMechanics on an entry that runs into another', () => {
  it('gives nothing to a trait whose key comes twice, and says so', () => {
    const feature = { key: 'a-b', name: 'B', level: null, description: 'You have Darkvision with a range of 60 feet.' };
    const done = withMechanics({
      entry: { key: 'a', name: 'A', features: [feature, feature] }, page: 1, status: 'check', notes: [],
    });
    expect(done.entry.features!.map((one) => one.effects)).toEqual([undefined, undefined]);
    expect(done.notes).toEqual([{ kind: 'duplicate-key', field: 'features', detail: 'B' }]);
  });
});

const TEMPORARY = 'When you do so, you gain a number of Temporary Hit Points equal to your Proficiency Bonus. ';
const ONCE = "Once you use this trait, you can't do so again until you finish a Long Rest.";
const DOWN = 'When you are reduced to 0 Hit Points but not killed outright, you can drop to 1 Hit Point instead. ';
const DASH = 'You can take the Dash action as a Bonus Action. ';
const HP = (amount: number) =>
  `Your Hit Point maximum increases by ${amount}, and it increases by ${amount} again whenever you gain a level. `;

describe('withMechanics where sentences clash', () => {
  it.each([
    ['two things an action does', DOWN + TEMPORARY + ONCE, 'actions'],
    ['two ways an action is taken', DASH + DOWN + ONCE, 'actions'],
    ['uses with no action', 'You have Resistance to Fire damage. ' + ONCE, 'resources'],
    ['two limits', DOWN + ONCE + ' ' + ONCE, 'resources'],
    ['two picks of one kind', 'You gain proficiency in one skill of your choice. '
      + 'You have proficiency in the Insight, Perception, or Survival skill.', 'choices'],
    ['two Hit Point amounts', HP(1) + HP(2), 'effects'],
    ['a lost full stop', 'You gain an Origin feat of your choice Skilled is recommended.', 'choices'],
  ])('doubts %s', (_, text, field) => {
    const done = read(text);
    expect(done.status).toBe('check');
    expect(done.feature[field as keyof PackFeature]).toBeUndefined();
  });

  it('reads a trait a book calls Size like any other', () => {
    const feature = { key: 'a-size', name: 'Size', level: null, description: 'You gain wings.' };
    const done = withMechanics({ entry: { key: 'a', name: 'A', features: [feature] }, page: 1, status: 'good', notes: [] });
    expect(done.status).toBe('check');
  });
});

describe('a species trait with a part it cannot hold', () => {
  it('doubts it', () => {
    const sentence = 'When you cast a spell, you can spend 1 Sorcery Point to cast it without any Verbal, Somatic, or '
      + 'Material components, except Material components that are consumed by the spell or that have a cost specified in the spell.';
    const done = withMechanics({
      entry: { key: 'a', name: 'A', features: [{ key: 'a-b', name: 'B', level: null, description: sentence }] },
      page: 1, status: 'good', notes: [],
    } as never);
    expect(done.status).toBe('check');
  });
});
