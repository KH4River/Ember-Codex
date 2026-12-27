import { describe, expect, it } from 'vitest';

import type { PackItem } from '../models/ContentPack';
import { groupByType } from './homebrewList';

const item = (name: string, extra: Partial<PackItem> = {}): PackItem => ({
  key: name,
  name,
  weight: 1,
  costCp: 100,
  requiresAttunement: false,
  ...extra,
});

const blade = item('Ember Blade', { weapon: { category: 'martial_melee', damageDice: '1d8' } });
const mail = item('Ash Mail', { armour: { armourType: 'heavy', baseAc: 16, stealthDisadvantage: true } });
const dart = item('Bone Dart', { ammunition: true });
const key = item('Rusty Key');

describe('groupByType', () => {
  it('lists each item under its type, empty types kept', () => {
    const groups = groupByType([key, dart, mail, blade]);
    expect(groups.map((group) => [group.type, group.items.map(({ name }) => name)])).toEqual([
      ['weapon', ['Ember Blade']],
      ['armour', ['Ash Mail']],
      ['ammunition', ['Bone Dart']],
      ['other', ['Rusty Key']],
    ]);
  });
});
