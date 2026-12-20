import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { PackItem } from '../models/ContentPack';
import type { CustomItemInput } from '../models/CustomItem';
import { customItems, itemGroups, itemPreview, itemSummary } from './homebrewList';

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

describe('itemPreview', () => {
  const english = (message: MessageRef): string => translate(EN, message);
  const blade: CustomItemInput = {
    name: 'Moonblade',
    weight: 3,
    costCp: 250,
    requiresAttunement: true,
    isMagicalItem: true,
    weapon: {
      category: 'martial_melee',
      damageDice: '1d8',
      damageType: 'radiant',
      properties: ['finesse', 'versatile'],
    },
  };

  it('shows the type, the weight and the cost', () => {
    expect(itemPreview(blade, english)).toEqual({
      name: 'Moonblade',
      kind: 'Weapons · Magic item',
      rows: [
        { label: 'Weight (lb)', value: '3' },
        { label: 'Cost (cp)', value: '250' },
      ],
      text: '',
    });
    expect(itemPreview({ ...blade, name: '' }, english).kind).toBeNull();
  });

  it('sums up a weapon or armour in one line', () => {
    expect(itemSummary(blade, english)).toBe(
      'Martial Melee · 1d8 Radiant · Finesse, Versatile · Requires attunement'
    );
    const armour = { armourType: 'light' as const, baseAc: 11, stealthDisadvantage: false };
    const worn = { ...blade, weapon: undefined, requiresAttunement: false, armour };
    expect(itemSummary(worn, english)).toBe('Light · Base AC 11');
  });
});
