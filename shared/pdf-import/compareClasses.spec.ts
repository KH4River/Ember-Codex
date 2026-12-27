import { describe, expect, it } from 'vitest';

import type { PackClass } from '../models/ContentPack';
import { compareClasses } from './compareClasses';
import type { DraftClass } from './types';

const feature = (name: string, level: number, description = 'You glow.') => ({ key: name, name, level, description });
const known: PackClass = {
  key: 'lamplighter', name: 'Lamplighter', hitDie: 8, spellcastingAbility: null, castingProgression: 'none',
  slotRecovery: null, savingThrows: ['CHA', 'WIS'], features: [feature('Kindle', 1), feature('Ward', 2)],
  subclasses: [{ key: 'ember', name: 'Ember Warden', unlockLevel: 3, features: [feature('Coals', 3)] }],
};
const drafted: DraftClass = {
  class: {
    ...known, hitDie: 10, savingThrows: ['WIS', 'CHA'],
    features: [feature('Kindle', 1, 'You  glow!'), feature('Extra', 5)],
  },
  columns: [], traitsText: '', page: 1, traitsPage: 1, named: [], status: 'check', notes: [],
};

describe('compareClasses', () => {
  const report = compareClasses([drafted], [known]);

  it('scores a field whatever the order of its list', () => {
    expect(report.fields['savingThrows']).toEqual({ right: 1, compared: 1, wrong: [] });
    expect(report.fields['hitDie']).toEqual({ right: 0, compared: 1, wrong: ['lamplighter'] });
  });

  it('counts features found, missed and added, subclass features too', () => {
    expect(report.features).toMatchObject({ found: 2, missed: ['lamplighter: 2 Ward'], added: ['lamplighter: 5 Extra'] });
  });

  it('compares a found feature text by its letters and numbers', () => {
    expect(report.descriptions).toEqual({ right: 2, compared: 2, wrong: [] });
  });
});
