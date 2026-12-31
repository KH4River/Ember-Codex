import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import { mechanicLines, proposalLines } from './mechanicLines';
import type { ReviewEntry, ReviewKind } from './review';

const t = (message: MessageRef) => translate(EN, message);
const lines = (kind: ReviewKind, entry: object, extra: object = {}) =>
  mechanicLines({ id: 'x', kind, page: 1, status: 'good', notes: [], entry, ...extra } as ReviewEntry, t);
const effect = (change: object) => ({ effects: [{ key: 'e', name: 'E', baseValue: 0, ...change }] });

describe('mechanicLines', () => {
  it('says nothing of an entry that gives nothing', () => {
    expect(lines('spells', { key: 'a', name: 'A' })).toEqual([]);
  });

  it('names each trait of a species with what it gives', () => {
    const features = [
      { name: 'Sight', ...effect({ senses: [{ kind: 'darkvision', rangeFeet: 60 }] }) },
      { name: 'Skill', choices: [{ key: 'skill', kind: 'skill', choose: 1 }] },
    ];
    expect(lines('species', { key: 'a', name: 'A', features })).toEqual(['Sight: Darkvision 60 ft', 'Skill: choose 1 skill']);
  });

  it('says what a feat changes and offers', () => {
    expect(lines('feats', {
      key: 'a', name: 'A',
      ...effect({ speeds: [{ kind: 'walk', speedDelta: 10 }], armourClass: { kind: 'bonus', base: 1 } }),
      choices: [{ key: 'ability', kind: 'ability', choose: 1, abilityBonus: 1, abilityMax: 20,
        options: [{ ability: 'STR' }, { ability: 'DEX' }] }],
    })).toEqual(['+10 ft speed', '+1 Armor Class', 'Strength or Dexterity +1 (maximum 20)']);
  });

  it('names a spell cast without a slot, and a changed cast', () => {
    const spells = [{ name: 'Jump', ref: 'srd-5.2.1/jump' }];
    expect(lines('invocations', { key: 'a', name: 'A', freeSpells: [{ spell: 'srd-5.2.1/jump', interval: 'at_will' }] }, { spells }))
      .toEqual(['Jump at will, without a spell slot']);
    expect(lines('metamagics', { key: 'a', name: 'A', effect: { activation: 'bonus_action' } }))
      .toEqual(['Casting time becomes a Bonus Action']);
  });
});

describe('proposalLines', () => {
  const note = (proposal: object) => ({ kind: 'unmapped-mechanic' as const, field: 'description', sentence: 'x', proposal });
  const feat = { id: 'x', kind: 'feats', page: 1, status: 'check', notes: [], entry: { key: 'a', name: 'A' } } as ReviewEntry;

  it('says what accepting would give', () => {
    expect(proposalLines(feat, note({ effect: { speeds: [{ kind: 'walk', speedDelta: 5 }] } }), t)).toEqual(['+5 ft speed']);
    expect(proposalLines(feat, note({}), t)).toEqual(['No effect on the sheet']);
  });
});
