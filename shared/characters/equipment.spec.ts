import type {
  Character,
  CreationContent,
  ItemDetail,
  StartingEquipmentDetail,
} from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import {
  backgroundPackages,
  classPackages,
  equipmentProblems,
  goldAfterPurchases,
  mergeItems,
  packageMoney,
  packageSelection,
  packagesForOwner,
} from './equipment';

/** Starting equipment is a package choice; the character stores the refs, the
 *  items and the gold, so these checks cover the turn between the two. */

const longsword: ItemDetail = {
  ref: 'pack/longsword',
  name: 'Longsword',
  weight: 3,
  costCp: 1500,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: {
    ref: 'pack/longsword',
    name: 'Longsword',
    category: 'martial_melee',
    damageDice: '1d8',
    damageType: 'slashing',
    properties: [],
    mastery: null,
  },
  armour: null,
};

const chainShirt: ItemDetail = {
  ref: 'pack/chain-shirt',
  name: 'Chain Shirt',
  weight: 20,
  costCp: 5000,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: null,
  armour: {
    type: 'medium',
    baseAc: 13,
    maxDexBonus: 2,
    stealthDisadvantage: false,
  },
};

const dagger: ItemDetail = {
  ref: 'pack/dagger',
  name: 'Dagger',
  weight: 1,
  costCp: 200,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: {
    ref: 'pack/dagger',
    name: 'Dagger',
    category: 'simple_melee',
    damageDice: '1d4',
    damageType: 'piercing',
    properties: ['finesse', 'light'],
    mastery: 'nick',
  },
  armour: null,
};

const rope: ItemDetail = {
  ref: 'pack/rope',
  name: 'Rope',
  weight: 5,
  costCp: 100,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: null,
  armour: null,
};

const spyglass: ItemDetail = {
  ref: 'pack/spyglass',
  name: 'Spyglass',
  weight: 1,
  costCp: 100000,
  requiresAttunement: false,
  ammunition: false,
  description: null,
  weapon: null,
  armour: null,
};

const fighterKit: StartingEquipmentDetail = {
  ref: 'pack/fighter-kit',
  name: 'Fighter Kit',
  ownerKind: 'class',
  owner: 'pack/fighter',
  entries: [
    {
      entryNo: 1,
      kind: 'item',
      item: 'pack/longsword',
      name: 'Longsword',
      quantity: 1,
      moneyCp: null,
      from: [],
    },
    {
      entryNo: 2,
      kind: 'choice',
      item: null,
      name: null,
      quantity: 1,
      moneyCp: null,
      from: [
        { ref: 'pack/dagger', name: 'Dagger' },
        { ref: 'pack/rope', name: 'Rope' },
      ],
    },
    {
      entryNo: 3,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: 1500,
      from: [],
    },
  ],
};

const fighterGold: StartingEquipmentDetail = {
  ref: 'pack/fighter-gold',
  name: 'Fighter Gold',
  ownerKind: 'class',
  owner: 'pack/fighter',
  entries: [
    {
      entryNo: 1,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: 5000,
      from: [],
    },
  ],
};

const wayfarerKit: StartingEquipmentDetail = {
  ref: 'pack/wayfarer-kit',
  name: 'Wayfarer Kit',
  ownerKind: 'background',
  owner: 'pack/wayfarer',
  entries: [
    {
      entryNo: 1,
      kind: 'item',
      item: 'pack/chain-shirt',
      name: 'Chain Shirt',
      quantity: 1,
      moneyCp: null,
      from: [],
    },
    {
      entryNo: 2,
      kind: 'money',
      item: null,
      name: null,
      quantity: null,
      moneyCp: 200,
      from: [],
    },
  ],
};

const content: CreationContent = {
  skills: [],
  tools: [],
  items: [longsword, chainShirt, dagger, rope, spyglass],
  conditions: [],
  languages: [],
  backgrounds: [],
  originFeats: [],
  feats: [],
  startingEquipment: [fighterKit, fighterGold, wayfarerKit],
};

function character(overrides: Partial<Character> = {}): Character {
  return {
    ...emptyCharacter('8b1f0000-0000-4000-8000-000000000009'),
    classes: [{ class: 'pack/fighter', level: 1, subclass: null }],
    background: 'pack/wayfarer',
    ...overrides,
  };
}

function equipped(ref: string) {
  return { item: ref, quantity: 1, equipped: true, attuned: false };
}

describe('starting equipment', () => {
  it('offers only the packages the owner declares', () => {
    const subject = character();

    expect(packagesForOwner(content, 'class', 'pack/fighter').map((pkg) => pkg.ref)).toEqual([
      'pack/fighter-kit',
      'pack/fighter-gold',
    ]);
    expect(classPackages(content, subject).map((pkg) => pkg.ref)).toEqual([
      'pack/fighter-kit',
      'pack/fighter-gold',
    ]);
    expect(backgroundPackages(content, subject).map((pkg) => pkg.ref)).toEqual([
      'pack/wayfarer-kit',
    ]);
  });

  it('turns the chosen packages into items, gold and option refs', () => {
    const selection = packageSelection([fighterKit, wayfarerKit], content, {});

    expect(selection.goldCp).toBe(1700);
    expect(selection.startingOptions).toEqual(['pack/fighter-kit', 'pack/wayfarer-kit']);
    expect(selection.items).toEqual([
      { item: 'pack/longsword', quantity: 1, equipped: true, attuned: false },
      { item: 'pack/dagger', quantity: 1, equipped: true, attuned: false },
      { item: 'pack/chain-shirt', quantity: 1, equipped: true, attuned: false },
    ]);
  });

  it('uses a recorded nested pick instead of the first pool item', () => {
    const selection = packageSelection([fighterKit], content, {
      'pack/fighter-kit#2': ['pack/rope'],
    });

    expect(selection.items.map((entry) => entry.item)).toEqual([
      'pack/longsword',
      'pack/rope',
    ]);
  });

  it('adds an item both packages grant once, with both quantities', () => {
    expect(
      mergeItems([
        equipped('pack/longsword'),
        { item: 'pack/longsword', quantity: 2, equipped: false, attuned: false },
      ]),
    ).toEqual([
      { item: 'pack/longsword', quantity: 3, equipped: true, attuned: false },
    ]);
  });

  it('counts package money and keeps gold above zero after purchases', () => {
    expect(packageMoney(fighterGold)).toBe(5000);
    expect(
      goldAfterPurchases(1700, [{ item: 'pack/spyglass', quantity: 1, costCp: 500 }]),
    ).toBe(1200);
    expect(
      goldAfterPurchases(1700, [{ item: 'pack/spyglass', quantity: 1, costCp: 2000 }]),
    ).toBe(0);
  });

  it('accepts a character whose items and gold match the packages', () => {
    const subject = character({
      items: [
        equipped('pack/longsword'),
        equipped('pack/dagger'),
        equipped('pack/chain-shirt'),
      ],
      goldCp: 1700,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
    });

    expect(equipmentProblems(subject, content)).toEqual([]);
  });

  it('asks for a package when the content declares one', () => {
    const problems = equipmentProblems(character(), content);

    expect(problems).toContain('a class starting package');
    expect(problems).toContain('a background starting package');
  });

  it('names a package the installed content no longer has', () => {
    const subject = character({ startingOptions: ['pack/gone'] });

    expect(equipmentProblems(subject, content)).toContain(
      'the starting package "pack/gone" is not installed',
    );
  });

  it('warns about a second class package', () => {
    const subject = character({
      startingOptions: ['pack/fighter-kit', 'pack/fighter-gold'],
    });

    expect(equipmentProblems(subject, content)).toContain('only one class starting package');
  });

  it('warns when a nested choice has no carried item', () => {
    const subject = character({
      items: [equipped('pack/longsword'), equipped('pack/chain-shirt')],
      goldCp: 1700,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
    });

    expect(equipmentProblems(subject, content)).toContain(
      'Fighter Kit asks for 1 item(s) from its list',
    );
  });

  it('warns about an item outside the packages unless custom gear is on', () => {
    const outside = character({
      items: [
        equipped('pack/longsword'),
        equipped('pack/dagger'),
        equipped('pack/chain-shirt'),
        equipped('pack/spyglass'),
      ],
      goldCp: 1700,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
    });
    expect(equipmentProblems(outside, content)).toContain(
      '"Spyglass" is outside the starting packages',
    );

    const custom = character({
      items: outside.items,
      goldCp: 1600,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
      rules: { ...outside.rules, allowCustomEquipment: true },
      purchases: [{ item: 'pack/spyglass', quantity: 1, costCp: 100 }],
    });
    expect(equipmentProblems(custom, content)).toEqual([]);
  });

  it('warns when a custom item has no receipt or the receipt outruns the gold', () => {
    const subject = character({
      items: [
        equipped('pack/longsword'),
        equipped('pack/dagger'),
        equipped('pack/chain-shirt'),
        equipped('pack/spyglass'),
      ],
      goldCp: 1700,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
      rules: {
        ...character().rules,
        allowCustomEquipment: true,
      },
    });
    expect(equipmentProblems(subject, content)).toContain(
      '"Spyglass" has no recorded purchase',
    );

    const overSpent = character({
      items: subject.items,
      goldCp: 0,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
      rules: subject.rules,
      purchases: [{ item: 'pack/spyglass', quantity: 1, costCp: 2000 }],
    });
    expect(equipmentProblems(overSpent, content)).toContain(
      'the purchases cost more than the packages provide',
    );
  });

  it('warns when the stored gold does not match the packages', () => {
    const subject = character({
      items: [
        equipped('pack/longsword'),
        equipped('pack/dagger'),
        equipped('pack/chain-shirt'),
      ],
      goldCp: 0,
      startingOptions: ['pack/fighter-kit', 'pack/wayfarer-kit'],
    });

    expect(equipmentProblems(subject, content)).toContain(
      'the character holds 0 cp but the packages leave 1700 cp',
    );
  });
});
