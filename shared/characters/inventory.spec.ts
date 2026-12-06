import { text } from '../i18n/messages';
import type { ActionDetail, SheetItemContent } from '../models/Sheet';
import { healingItemRefs, itemAffects, orderInventory } from './inventory';
import type { OrderableItem } from './inventory';

const row = (overrides: Partial<OrderableItem> = {}): OrderableItem => ({
  ref: 'test/item',
  name: 'Item',
  costCp: 0,
  isMagicalItem: false,
  healing: false,
  affects: false,
  ...overrides,
});

const names = (rows: readonly OrderableItem[]): string[] =>
  rows.map((entry) => entry.name);

const item = (overrides: Partial<SheetItemContent> = {}): SheetItemContent => ({
  ref: 'test/item',
  name: 'Item',
  weight: 1,
  costCp: 0,
  requiresAttunement: false,
  isMagicalItem: false,
  hasEffects: false,
  description: null,
  armour: null,
  weapon: null,
  ...overrides,
});

const action = (overrides: Partial<ActionDetail> = {}): ActionDetail => ({
  ref: 'test/action',
  key: 'action',
  name: text('Action'),
  source: 'content',
  group: 'item',
  activation: 'action',
  note: null,
  ownerKind: 'item',
  owner: 'test/item',
  costs: [],
  steps: [],
  ...overrides,
});

const healStep = {
  kind: 'heal' as const,
  label: [],
  ability: null,
  proficiency: 'none' as const,
  bonus: 0,
  damageBonus: 0,
  dc: null,
  damage: [],
  dice: '2d4',
  note: null,
  duration: null,
  condition: null,
  effect: null,
  concentration: false,
  resource: null,
  amount: null,
};

describe('inventory order', () => {
  it('puts a healing item above anything else, however cheap', () => {
    const rows = [
      row({ ref: 'a', name: 'Rope', costCp: 100, affects: true }),
      row({ ref: 'b', name: 'Potion', costCp: 5, healing: true }),
    ];

    expect(names(orderInventory(rows))).toEqual(['Potion', 'Rope']);
  });

  it('puts an item that changes a stat or an action above a plain one', () => {
    const rows = [
      row({ ref: 'a', name: 'Rations', costCp: 500 }),
      row({ ref: 'b', name: 'Shield', costCp: 1, affects: true }),
    ];

    expect(names(orderInventory(rows))).toEqual(['Shield', 'Rations']);
  });

  it('puts a magic item first inside each band, then the dearest', () => {
    const rows = [
      row({ ref: 'a', name: 'Mundane dear', costCp: 900, affects: true }),
      row({ ref: 'b', name: 'Magic cheap', costCp: 10, affects: true, isMagicalItem: true }),
      row({ ref: 'c', name: 'Magic dear', costCp: 20, affects: true, isMagicalItem: true }),
    ];

    expect(names(orderInventory(rows))).toEqual([
      'Magic dear',
      'Magic cheap',
      'Mundane dear',
    ]);
  });

  it('breaks a full tie by name, so the order is stable', () => {
    const rows = [
      row({ ref: 'a', name: 'Rope' }),
      row({ ref: 'b', name: 'Lantern' }),
    ];

    expect(names(orderInventory(rows))).toEqual(['Lantern', 'Rope']);
  });
});

describe('what an inventory row is', () => {
  it('finds a healing item on its own heal action', () => {
    const refs = healingItemRefs([
      action({ owner: 'test/potion', steps: [healStep] }),
      action({ owner: 'test/rope' }),
    ]);

    expect([...refs]).toEqual(['test/potion']);
  });

  it('treats a weapon, armour, an effect or its own action as affecting the character', () => {
    expect(itemAffects(item({ weapon: null }), [])).toBe(false);
    expect(itemAffects(item({ hasEffects: true }), [])).toBe(true);
    expect(itemAffects(item(), [action({ owner: 'test/item' })])).toBe(true);
    expect(
      itemAffects(item(), [action({ owner: 'test/other' })]),
    ).toBe(false);
  });
});
