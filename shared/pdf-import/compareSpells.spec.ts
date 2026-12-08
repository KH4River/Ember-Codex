import { describe, expect, it } from 'vitest';

import type { PackSpell } from '../models/ContentPack';
import { compareSpells } from './compareSpells';
import type { DraftSpell } from './types';

const reference: PackSpell = { key: 'ember-lance', name: 'Ember Lance', spellLevel: 3, school: 'evocation',
  castingTime: 'Action', spellRange: '60 feet', duration: 'Up to 1 minute', concentration: true,
  ritual: false, verbal: true, somatic: true, material: false, materialCostCp: 0,
  description: 'A lance of embers.' };

const drafted = (spell: DraftSpell['spell'], status: DraftSpell['status'] = 'good'): DraftSpell =>
  ({ page: 1, status, notes: [], spell });

describe('compareSpells', () => {
  it('scores each field and the good entries', () => {
    const draft = drafted({ ...reference, duration: 'up to 1 minute', spellRange: '90 feet' });
    const result = compareSpells([draft], [reference, { ...reference, key: 'lost-hymn', name: 'Lost Hymn' }]);
    expect(result.matched).toBe(1);
    expect(result.unmatched).toEqual(['lost-hymn']);
    expect(result.fields.find((f) => f.field === 'spellRange'))
      .toEqual({ field: 'spellRange', compared: 1, correct: 0, wrongKeys: ['ember-lance'] });
    expect(result.fields.find((f) => f.field === 'duration')?.correct).toBe(1);
    expect(result.good).toEqual({ compared: 11, correct: 10 });
  });

  it('compares mechanics by value and a description by its words', () => {
    const withDamage: PackSpell = { ...reference, damage: [{ dice: '8d6', type: 'fire' }] };
    const result = compareSpells([drafted({
      ...reference, damage: [{ type: 'fire', dice: '8d6' }], description: 'A LANCE, of embers!',
    }, 'check')], [withDamage]);
    const correct = (field: string) => result.fields.find((f) => f.field === field)?.correct;
    expect([correct('damage'), correct('description')]).toEqual([1, 1]);
    expect(result.good).toEqual({ compared: 0, correct: 0 });
  });

  it('counts the good spells that have any field wrong', () => {
    const lance = drafted({ ...reference, spellRange: '90 feet', duration: 'Instantaneous' });
    const hymn = drafted({ ...reference, key: 'lost-hymn', name: 'Lost Hymn' });
    const doubtful = drafted({ ...reference, key: 'ash-veil', name: 'Ash Veil' }, 'check');
    const homebrew = drafted({ ...reference, key: 'own-spell', name: 'Own Spell' });
    const result = compareSpells([lance, hymn, doubtful, homebrew], [
      reference,
      { ...reference, key: 'lost-hymn', name: 'Lost Hymn' },
      { ...reference, key: 'ash-veil', name: 'Ash Veil' },
    ]);
    expect(result.spells).toEqual({ found: 4, good: 3, goodScored: 2, goodWrong: 1, goodWrongKeys: ['ember-lance'] });
  });

  it('counts a field one side lacks as wrong', () => {
    const result = compareSpells([drafted({ ...reference, save: { ability: 'DEX' } })], [reference]);
    expect(result.fields.find((f) => f.field === 'save')).toMatchObject({ compared: 1, correct: 0 });
  });
});
