import { readFileSync } from 'node:fs';

import type { SheetResource, SheetSlotRestore } from '../models/Sheet';
import { deepFreeze, sheetWith, step } from '../testing/sheet-fixture';
import type { ResourceContext } from './combat';
import {
  adjustResource,
  recovered,
  regain,
  resourceContext,
  resourceMax,
  setResourceMax,
  slotBudget,
  spend,
  spendAmmunition,
  spendSlot,
  spendUse,
  stepAmount,
  pips,
  usesText,
} from './sheetResources';

const resource = (overrides: Partial<SheetResource> = {}): SheetResource => ({
  ref: 'test/pool',
  name: 'Pool',
  classRef: null,
  featureRef: null,
  terms: [{ kind: 'constant', amount: 4 }],
  maxByLevel: [],
  minimum: 0,
  recovery: [],
  manual: false,
  level: 1,
  spent: 0,
  maxOverride: null,
  shortRestGeneration: 0,
  longRestGeneration: 0,
  ...overrides,
});

const withResources = (...resources: SheetResource[]) => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: {
        ...base.character,
        classes: [{ class: 'test/monk', level: 5, subclass: null }],
      },
      resources,
    }),
  );
};

const context: ResourceContext = {
  classLevel: (ref) => {
    if (ref === 'test/monk') return 5;
    return 0;
  },
  characterLevel: 5,
  abilityModifier: () => 2,
  proficiencyBonus: 3,
};

describe('resourceMax', () => {
  it('reads the override first', () => {
    const sheet = withResources(resource({ maxOverride: 9 }));
    expect(resourceMax(sheet, sheet.resources[0])).toBe(9);
  });

  it('sums constant and class-level terms', () => {
    const sheet = withResources(
      resource({
        terms: [
          { kind: 'constant', amount: 1 },
          { kind: 'class_level', class: 'test/monk' },
        ],
      }),
    );
    expect(resourceMax(sheet, sheet.resources[0])).toBe(6);
  });

  it('is null when a term is manual', () => {
    const sheet = withResources(resource({ terms: [{ kind: 'manual' }] }));
    expect(resourceMax(sheet, sheet.resources[0])).toBeNull();
  });
});

describe('spending a resource', () => {
  it('may pass the maximum, as the pips always allowed', () => {
    const sheet = withResources(resource({ spent: 4 }));
    expect(spend(sheet, 'test/pool', 3).resources[0].spent).toBe(7);
  });

  it('never goes below zero', () => {
    const sheet = withResources(resource({ spent: 1 }));
    expect(regain(sheet, 'test/pool', 5).resources[0].spent).toBe(0);
  });

  it('leaves the other pools alone and the input untouched', () => {
    const other = resource({ ref: 'test/other', spent: 2 });
    const sheet = withResources(resource(), other);
    const next = spend(sheet, 'test/pool', 1);
    expect(next.resources[1]).toBe(other);
    expect(sheet.resources[0].spent).toBe(0);
  });

  it('sets and clears the typed maximum', () => {
    const sheet = withResources(resource());
    const typed = setResourceMax(sheet, 'test/pool', 7);
    expect(typed.resources[0].maxOverride).toBe(7);
    expect(setResourceMax(typed, 'test/pool', null).resources[0].maxOverride).toBeNull();
  });
});

describe('adjustResource', () => {
  it('stops a positive amount at the maximum', () => {
    const sheet = withResources(resource({ spent: 3 }));
    expect(adjustResource(sheet, 'test/pool', 5).resources[0].spent).toBe(4);
  });

  it('does not clamp a pool whose maximum is typed by hand', () => {
    const sheet = withResources(resource({ terms: [{ kind: 'manual' }], spent: 3 }));
    expect(adjustResource(sheet, 'test/pool', 5).resources[0].spent).toBe(8);
  });

  it('gives points back down to zero', () => {
    const sheet = withResources(resource({ spent: 2 }));
    expect(adjustResource(sheet, 'test/pool', -5).resources[0].spent).toBe(0);
  });
});

describe('uses', () => {
  it('counts a use spent and floors at zero', () => {
    const sheet = deepFreeze(
      sheetWith({
        uses: [
          { effect: 'test/a', usesSpent: 1, shortRestGeneration: 0, longRestGeneration: 0 },
          { effect: 'test/b', usesSpent: 0, shortRestGeneration: 0, longRestGeneration: 0 },
        ],
      }),
    );
    expect(spendUse(sheet, 'test/a', 1).uses[0].usesSpent).toBe(2);
    expect(spendUse(sheet, 'test/a', -4).uses[0].usesSpent).toBe(0);
    expect(spendUse(sheet, 'test/a', 1).uses[1]).toBe(sheet.uses[1]);
  });
});

describe('spell slots', () => {
  const row = (pool: 'spellcasting' | 'pact', slotLevel: number, spent: number) => ({
    pool,
    slotLevel,
    spent,
    shortRestGeneration: 0,
    longRestGeneration: 0,
  });

  it('spends and returns slots in the named pool only', () => {
    const sheet = deepFreeze(
      sheetWith({ spellSlots: [row('spellcasting', 2, 1), row('pact', 2, 1)] }),
    );
    const next = spendSlot(sheet, 'pact', 2, 1);
    expect(next.spellSlots[0].spent).toBe(1);
    expect(next.spellSlots[1].spent).toBe(2);
    expect(spendSlot(sheet, 'spellcasting', 2, -3).spellSlots[0].spent).toBe(0);
  });

  it('adds a row for a level that has none', () => {
    const sheet = deepFreeze(sheetWith({ spellSlots: [row('spellcasting', 1, 1)] }));
    const next = spendSlot(sheet, 'spellcasting', 3, 1);
    expect(next.spellSlots).toHaveLength(2);
    expect(next.spellSlots[1]).toEqual(row('spellcasting', 3, 1));
    expect(spendSlot(sheet, 'spellcasting', 3, -1).spellSlots[1].spent).toBe(0);
  });
});

describe('ammunition', () => {
  it('spends one from the named item and stops at zero', () => {
    const base = sheetWith();
    const sheet = deepFreeze(
      sheetWith({
        character: {
          ...base.character,
          items: [
            { item: 'test/arrow', quantity: 1, equipped: false, attuned: false },
            { item: 'test/bolt', quantity: 5, equipped: false, attuned: false },
          ],
        },
      }),
    );
    const once = spendAmmunition(sheet, 'test/arrow');
    expect(once.character.items[0].quantity).toBe(0);
    expect(once.character.items[1].quantity).toBe(5);
    expect(spendAmmunition(once, 'test/arrow').character.items[0].quantity).toBe(0);
  });
});

describe('recovered', () => {
  const pool = (spent: number) =>
    resource({
      spent,
      recovery: [
        { event: 'short_rest', amount: 1 },
        { event: 'long_rest' },
      ],
    });

  it('gives back the stated amount on the stated rest', () => {
    expect(recovered(pool(3), 'short_rest', context)).toBe(2);
  });

  it('gives back everything when the amount is omitted', () => {
    expect(recovered(pool(3), 'long_rest', context)).toBe(0);
  });

  it('leaves the pool alone for a rest it does not name', () => {
    const longOnly = resource({ spent: 3, recovery: [{ event: 'long_rest' }] });
    expect(recovered(longOnly, 'short_rest', context)).toBe(3);
  });

  it('waits for the level a recovery names', () => {
    const inspiration = (level: number) =>
      resource({
        spent: 3,
        level,
        recovery: [{ event: 'long_rest' }, { event: 'short_rest', fromLevel: 5 }],
      });

    expect(recovered(inspiration(4), 'short_rest', context)).toBe(3);
    expect(recovered(inspiration(5), 'short_rest', context)).toBe(0);
    expect(recovered(inspiration(4), 'long_rest', context)).toBe(0);
  });

  it('reads a half-level term', () => {
    const halved = resource({
      spent: 4,
      recovery: [
        {
          event: 'long_rest',
          terms: [{ kind: 'half_level', class: 'test/monk' }],
        },
      ],
    });
    expect(recovered(halved, 'long_rest', context)).toBe(2);
  });
});

describe('stepAmount', () => {
  it('is the plain amount when no term is named', () => {
    expect(stepAmount(step({ amount: 3 }), context)).toBe(3);
    expect(stepAmount(step({ amount: null }), context)).toBe(0);
  });

  it('reads a class-level term', () => {
    const named = step({ amountKind: 'class_level', amountClass: 'test/monk' });
    expect(stepAmount(named, context)).toBe(5);
  });
});

describe('slotBudget', () => {
  const maxima = [
    { level: 1, max: 4 },
    { level: 2, max: 3 },
  ];
  const restore = (overrides: Partial<SheetSlotRestore>): SheetSlotRestore => ({
    pool: 'spellcasting',
    budgetKind: 'all',
    classRef: null,
    rounding: 'down',
    maxSlotLevel: null,
    ...overrides,
  });

  it('counts every slot level for all', () => {
    expect(slotBudget(restore({}), maxima, context)).toBe(10);
  });

  it('halves the total and rounds as told', () => {
    const half = { budgetKind: 'half_max' } as const;
    expect(slotBudget(restore({ ...half, rounding: 'down' }), maxima, context)).toBe(5);
    expect(slotBudget(restore({ ...half, rounding: 'up' }), [{ level: 1, max: 3 }], context)).toBe(2);
  });

  it('halves a class level for half_level', () => {
    const named = { budgetKind: 'half_level', classRef: 'test/monk' } as const;
    expect(slotBudget(restore({ ...named, rounding: 'down' }), maxima, context)).toBe(2);
    expect(slotBudget(restore({ ...named, rounding: 'up' }), maxima, context)).toBe(3);
  });
});

describe('resourceContext', () => {
  it('reads class levels and the proficiency bonus from the sheet', () => {
    const built = resourceContext(withResources());
    expect(built.characterLevel).toBe(5);
    expect(built.classLevel('test/monk')).toBe(5);
    expect(built.classLevel('test/other')).toBe(0);
    expect(built.proficiencyBonus).toBe(3);
  });
});

describe('purity', () => {
  it('reads no ambient randomness or clock', () => {
    const source = readFileSync(new URL('./sheetResources.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});

describe('pips', () => {
  it('marks the spent pips first, and a press reverses its pip', () => {
    expect(pips(3, 1)).toEqual([
      { used: true, change: -1 },
      { used: false, change: 1 },
      { used: false, change: 1 },
    ]);
  });

  it('has a pip per use however far the pool is overspent', () => {
    expect(pips(2, 9).map((pip) => pip.used)).toEqual([true, true]);
  });

  it('has no pips without a maximum', () => {
    expect(pips(0, 1)).toEqual([]);
  });

  it('says what is left of the maximum', () => {
    expect(usesText(3, 1)).toBe('2/3');
  });
});
