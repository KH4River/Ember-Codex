import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type {
  CharacterItem,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
  StartingEquipmentEntry,
} from '../models/Character';
import {
  applyEquipment,
  equipmentView,
  formatCopper,
  recordedPicks,
  selectPackage,
  setAttuned,
  setEquipped,
  setItemQuantity,
  stepItem,
  togglePackageChoice,
  type EquipmentInputs,
  type EquipmentResult,
  type EquipmentView,
} from './creationEquipment';
import { emptyContent } from './creationSources';

const t = (message: MessageRef): string => translate(EN, message);

function item(ref: string, costCp = 0): ItemDetail {
  return {
    ref,
    name: ref,
    costCp,
    requiresAttunement: true,
    ammunition: false,
    weapon: null,
    armour: null,
  } as ItemDetail;
}

function entry(entryNo: number, patch: Partial<StartingEquipmentEntry>): StartingEquipmentEntry {
  return {
    entryNo,
    kind: 'item',
    item: null,
    name: null,
    quantity: 1,
    moneyCp: null,
    from: [],
    ...patch,
  };
}

const pool = [
  { ref: 'pack/sword', name: 'Sword' },
  { ref: 'pack/axe', name: 'Axe' },
];
const kit: StartingEquipmentDetail = {
  ref: 'pack/kit',
  name: 'Kit',
  ownerKind: 'class',
  owner: 'pack/fighter',
  entries: [entry(1, { kind: 'choice', from: pool }), entry(2, { kind: 'money', moneyCp: 1000 })],
};
const twoChoices: StartingEquipmentDetail = {
  ...kit,
  entries: [entry(1, { kind: 'choice', from: pool }), entry(2, { kind: 'choice', from: pool })],
};
const bgKit: StartingEquipmentDetail = {
  ref: 'pack/bg-a',
  name: 'Bg',
  ownerKind: 'background',
  owner: 'pack/bg',
  entries: [entry(1, { item: 'pack/rope', name: 'Rope' })],
};

const content: CreationContent = {
  ...emptyContent(),
  items: [item('pack/sword', 500), item('pack/axe'), item('pack/rope', 200)],
};

const dagger: ItemDetail = {
  ...item('pack/dagger', 200),
  name: 'Dagger',
  weapon: { damageDice: '1d4', damageType: 'piercing' } as ItemDetail['weapon'],
};
const shopContent: CreationContent = {
  ...emptyContent(),
  items: [
    dagger,
    { ...item('pack/arrow'), name: 'Arrow', ammunition: true },
    { ...item('pack/cord'), name: 'Cordón' },
  ],
};

const carried = (ref: string, quantity = 1, attuned = false): CharacterItem => ({
  item: ref,
  quantity,
  equipped: false,
  attuned,
});

const reopened: EquipmentInputs = {
  content,
  classPackages: [kit],
  backgroundPackages: [bgKit],
  items: [carried('pack/axe')],
  goldCp: 1000,
  startingOptions: ['pack/kit'],
  purchases: [],
  allowCustomEquipment: false,
  attunementCap: 3,
  picks: {},
};

function changeOf(result: EquipmentResult) {
  if (result === null || 'warning' in result) throw new Error('refused');
  return result.change;
}

const rowsOf = (view: EquipmentView) => view.groups.flatMap((group) => group.rows);

const refsOf = (result: EquipmentResult) => changeOf(result).items.map((row) => row.item);

describe('creationEquipment', () => {
  it('keeps a carried choice when another package is chosen', () => {
    const result = selectPackage(reopened, 'background', 'pack/bg-a');

    expect(refsOf(result).sort()).toEqual(['pack/axe', 'pack/rope']);
    expect(changeOf(result).goldCp).toBe(1000);
  });

  it('gives two entries over one pool their own picks', () => {
    const both = {
      ...reopened,
      classPackages: [twoChoices],
      items: [carried('pack/sword'), carried('pack/axe')],
    };

    expect(recordedPicks(both)).toEqual({
      'pack/kit#1': ['pack/sword'],
      'pack/kit#2': ['pack/axe'],
    });
  });

  it('does not give one entry the item another has picked', () => {
    const picked = {
      ...reopened,
      classPackages: [twoChoices],
      items: [carried('pack/sword'), carried('pack/axe')],
      picks: { 'pack/kit#2': ['pack/sword'] },
    };

    expect(recordedPicks(picked)['pack/kit#1']).toEqual(['pack/axe']);
  });

  it('does not take a bought item for the package choice', () => {
    const bought = {
      ...reopened,
      items: [carried('pack/sword'), carried('pack/axe')],
      purchases: [{ item: 'pack/sword', quantity: 1, costCp: 500 }],
    };

    expect(recordedPicks(bought)['pack/kit#1']).toEqual(['pack/axe']);
  });

  it('gives a package not yet chosen its default', () => {
    const fresh = { ...reopened, items: [], startingOptions: [] };

    expect(refsOf(selectPackage(fresh, 'class', 'pack/kit'))).toEqual(['pack/sword']);
  });

  it('remembers what a replaced package held', () => {
    const other = { ...kit, ref: 'pack/other', entries: [entry(1, { item: 'pack/rope' })] };
    const two = { ...reopened, classPackages: [kit, other] };

    const result = selectPackage(two, 'class', 'pack/other');

    expect(result).toMatchObject({ picks: { 'pack/kit#1': ['pack/axe'] } });
    expect(refsOf(result)).toEqual(['pack/rope']);
  });

  it('ticks and counts what is carried', () => {
    const view = equipmentView(reopened, 'axe', t);

    expect(view.choices[0].options.map((option) => option.checked)).toEqual([false, true]);
    expect(rowsOf(view).map((row) => [row.ref, row.quantity])).toEqual([['pack/axe', 1]]);
    expect(view.missingLabel).toBe(t({ key: 'creation.equipment.missingBackground' }));
  });

  it('swaps a package choice and refuses one past the quantity', () => {
    expect(togglePackageChoice(reopened, 'pack/kit', 1, 'pack/sword', true, t)).toHaveProperty(
      'warning'
    );
    expect(refsOf(togglePackageChoice(reopened, 'pack/kit', 1, 'pack/axe', false, t))).toEqual([]);
  });

  it('buys above the package amount within its gold', () => {
    const custom = { ...reopened, allowCustomEquipment: true };

    expect(changeOf(setItemQuantity(custom, 'pack/rope', '2', t)).goldCp).toBe(600);
    expect(setItemQuantity(custom, 'pack/rope', '6', t)).toHaveProperty('warning');
    expect(setItemQuantity(custom, 'pack/axe', '0', t)).toHaveProperty('warning');
    expect(setItemQuantity(reopened, 'pack/rope', '2', t)).toHaveProperty('warning');
    expect(setItemQuantity(custom, 'pack/rope', '1.5', t)).toBeNull();
  });

  it('refuses a fourth attunement', () => {
    const items = ['a', 'b', 'c'].map((ref) => carried(ref, 1, true));
    const full = { ...reopened, items: [...items, carried('d')] };

    expect(setAttuned(full, 'd', true, t)).toHaveProperty('warning');
    expect(setAttuned(full, 'missing', true, t)).toBeNull();
    expect(changeOf(setEquipped(full, 'd', true)).items[3].equipped).toBe(true);
  });

  it('writes copper as gold when it divides', () => {
    expect([formatCopper(200, t), formatCopper(250, t)]).toEqual([
      t({ key: 'creation.currency.gp', values: { amount: 2 } }),
      t({ key: 'creation.currency.cp', values: { amount: 250 } }),
    ]);
  });

  it('keeps the picks and the last refusal between presses', () => {
    const memory = { picks: {}, warning: null };

    const refused = applyEquipment(memory, { warning: 'no' });
    expect(refused).toEqual({ memory: { picks: {}, warning: 'no' }, change: null });

    const pressed = togglePackageChoice(reopened, 'pack/kit', 1, 'pack/axe', false, t);
    const applied = applyEquipment(refused.memory, pressed);
    expect(applied.memory).toEqual({ picks: { 'pack/kit#1': [] }, warning: null });
    expect(applied.change).toEqual(changeOf(pressed));
    expect(applyEquipment(refused.memory, null)).toEqual({ memory: refused.memory, change: null });
  });

  it('counts the carried copies where items are added by hand', () => {
    const manual = { ...reopened, classPackages: [], backgroundPackages: [], items: [carried('pack/rope', 2)] };
    const rope = rowsOf(equipmentView(manual, '', t)).find((row) => row.ref === 'pack/rope');

    expect(rope?.quantity).toBe(2);
    expect(changeOf(stepItem(manual, 'pack/rope', 1, t)).items).toEqual([
      expect.objectContaining({ item: 'pack/rope', quantity: 3 }),
    ]);
    expect(changeOf(stepItem(manual, 'pack/sword', 1, t)).items).toHaveLength(2);
  });

  it('offers the packages that exist when the other owner has none, and says so', () => {
    const view = equipmentView({ ...reopened, backgroundPackages: [] }, '', t);

    expect(view.manualFallback).toBe(false);
    expect(view.customAllowed).toBe(true);
    expect(view.classPackages.length).toBeGreaterThan(0);
    expect(view.notices).toEqual([
      'The chosen background has no starting package. Add what it carries below; custom purchases are open.',
    ]);
    expect(equipmentView(reopened, '', t).notices).toEqual([]);
  });

  it('shows how many of each item are carried', () => {
    const two = { ...reopened, items: [carried('pack/axe', 2)] };

    expect(equipmentView(two, '', t).carried.map((row) => row.quantity)).toEqual([2]);
  });

  it('groups the shop by type, empty groups included', () => {
    const view = equipmentView({ ...reopened, content: shopContent }, '', t);

    expect(view.searching).toBe(false);
    expect(view.groups.map((group) => [group.label, group.rows.map((row) => row.name)])).toEqual([
      ['Weapons', ['Dagger']],
      ['Armour', []],
      ['Ammunition', ['Arrow']],
      ['Other items', ['Cordón']],
    ]);
  });

  it('keeps only the groups with a match while searching, ignoring accents', () => {
    const view = equipmentView({ ...reopened, content: shopContent }, ' cordon ', t);

    expect(view.searching).toBe(true);
    expect(view.groups.map((group) => group.type)).toEqual(['other']);
    expect(equipmentView({ ...reopened, content: shopContent }, 'zzz', t).groups).toEqual([]);
  });

  it('says what a weapon does beside its price', () => {
    const rows = rowsOf(equipmentView({ ...reopened, content: shopContent }, '', t));

    expect(rows.map((row) => row.detail)).toEqual(['2 gp each · 1d4 Piercing', 'free', 'free']);
  });

  it('removes down to what the packages give and no further', () => {
    const removable = (inputs: EquipmentInputs) =>
      rowsOf(equipmentView(inputs, 'axe', t))[0].removable;
    const bought = { ...reopened, purchases: [{ item: 'pack/axe', quantity: 1, costCp: 0 }] };
    const manual = { ...reopened, classPackages: [], backgroundPackages: [] };

    expect(removable(reopened)).toBe(false);
    expect(removable(bought)).toBe(true);
    expect(removable(manual)).toBe(true);
    expect(removable({ ...manual, items: [] })).toBe(false);
  });
});
