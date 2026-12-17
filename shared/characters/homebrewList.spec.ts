import { describe, expect, it } from 'vitest';

import type { PackItem } from '../models/ContentPack';
import { customItems, itemGroups } from './homebrewList';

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

describe('itemGroups', () => {
  it('lists each item under its type, empty types kept', () => {
    const groups = itemGroups([key, dart, mail, blade], '');
    expect(groups.map((group) => [group.type, group.items.map(({ name }) => name)])).toEqual([
      ['weapon', ['Ember Blade']],
      ['armour', ['Ash Mail']],
      ['ammunition', ['Bone Dart']],
      ['other', ['Rusty Key']],
    ]);
  });

  it('keeps only the names that match', () => {
    const found = itemGroups([key, blade], ' rusty ').flatMap((group) => group.items);
    expect(found).toEqual([key]);
  });
});

describe('customItems', () => {
  it('is empty while the custom pack is not installed', async () => {
    const api = {
      listPacks: async () => [],
      exportPack: async (): Promise<string> => {
        throw new Error('no such pack');
      },
    };
    await expect(customItems(api)).resolves.toEqual([]);
  });
});
