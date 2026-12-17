import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { CreatedItem } from '../models/CustomItem';
import type { SheetData, SheetItemContent } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import {
  addCreatedItem,
  inventoryEntries,
  removeItem,
  setQuantity,
  toggleAttuned,
  toggleEquipped,
} from './sheetItems';

const t = (message: MessageRef): string => translate(EN, message);

const content: SheetItemContent = {
  ref: 'test/cloak',
  name: 'Cloak',
  weight: 1,
  costCp: 0,
  requiresAttunement: false,
  isMagicalItem: true,
  hasEffects: false,
  description: null,
  armour: null,
  weapon: null,
};

const carrying = (equipped: boolean): SheetData => {
  const base = sheetWith();
  return sheetWith({
    items: [content],
    character: {
      ...base.character,
      items: [{ item: content.ref, quantity: 3, equipped, attuned: false }],
    },
  });
};

const carried = (sheet: SheetData) => sheet.character.items[0];

describe('carried items', () => {
  it('flips the equipped and attuned marks', () => {
    expect(carried(toggleEquipped(carrying(false), content.ref)).equipped).toBe(true);
    expect(carried(toggleAttuned(carrying(false), content.ref)).attuned).toBe(true);
  });

  it('takes a count of at least one, floored', () => {
    const sheet = carrying(false);
    for (const typed of ['0', '', '-1', 'two']) {
      expect(setQuantity(sheet, content.ref, typed)).toBe(sheet);
    }
    expect(carried(setQuantity(sheet, content.ref, '2.7')).quantity).toBe(2);
  });

  it('words each row and its buttons', () => {
    const [entry] = inventoryEntries(carrying(true), t);
    expect(entry.badges.map((badge) => badge.kind)).toEqual(['magic', 'equipped']);
    expect(entry.quantityText).toBe(
      t({ key: 'sheet.quantityWeight', values: { quantity: 3, weight: 1 } })
    );
    expect(entry.costText).toBeNull();
    expect(entry.equipLabel).toBe(t({ key: 'sheet.unequip' }));
    expect(entry.attuneLabel).toBeNull();
  });
});

describe('addCreatedItem', () => {
  const created: CreatedItem = {
    ref: 'homebrew/lamp',
    input: { name: 'Lamp', weight: 1, costCp: 50 } as CreatedItem['input'],
  };

  it('adds the item and carries one of it, once', () => {
    const once = addCreatedItem(sheetWith(), created);
    expect(once.items.map((item) => item.name)).toEqual(['Lamp']);
    expect(once.character.items).toEqual([
      { item: 'homebrew/lamp', quantity: 1, equipped: false, attuned: false },
    ]);
    expect(addCreatedItem(once, created)).toBe(once);
  });
});

describe('removeItem', () => {
  it('drops the row and leaves the rest of the sheet', () => {
    const sheet = carrying(true);
    expect(removeItem(sheet, content.ref).character.items).toEqual([]);
    expect(sheet.character.items).toHaveLength(1);
  });

  it('is the same sheet for an item that is not carried', () => {
    const sheet = carrying(true);
    expect(removeItem(sheet, 'test/none')).toBe(sheet);
  });
});
