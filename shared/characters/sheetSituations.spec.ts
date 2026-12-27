import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate } from '../i18n/messages';
import type { ArmourChoice } from '../models/Character';
import type { SheetData, SheetItemContent } from '../models/Sheet';
import { action, sheetEffect, sheetWith, step } from '../testing/sheet-fixture';
import { deriveSheet, effectRollBonus, liveEffects } from './derive';
import { hitBonus, planD20, reasonFor, type D20Request } from './sheetRolls';
import { damageOutcome } from './sheetOutcomes';

const unspent = { turn: new Set<number>(), rest: new Set<number>() };

function suit(armour: Partial<ArmourChoice>): SheetItemContent {
  return {
    ref: 'test/plate',
    name: 'Plate',
    weight: 65,
    costCp: 0,
    requiresAttunement: false,
    armour: { type: 'heavy', baseAc: 18, maxDexBonus: 0, stealthDisadvantage: true, ...armour },
    weapon: null,
  } as unknown as SheetItemContent;
}

function wearing(item: SheetItemContent, overrides: Partial<SheetData> = {}): SheetData {
  const sheet = sheetWith({
    items: [item],
    speed: 30,
    training: {
      armourTypes: ['light', 'medium', 'heavy', 'shield'],
      weaponCategories: [],
      weaponLimits: [],
      tools: [],
      languages: [],
    },
    ...overrides,
  });
  return {
    ...sheet,
    character: {
      ...sheet.character,
      items: [{ item: item.ref, quantity: 1, equipped: true, attuned: false }],
    },
  };
}

function suffering(condition: string): SheetData {
  return sheetWith({ speed: 30, conditions: [{ condition, severity: 1, remainingRounds: null }] });
}

const stealth: D20Request = {
  kind: 'skill_check',
  label: { key: 'sheet.log.check', values: { action: 'Stealth' } },
  scopes: ['ability_check', 'skill_check'],
  ability: 'DEX',
  proficient: true,
  skill: 'stealth',
};

describe('worn armour', () => {
  it('puts Disadvantage on Stealth, and on no other skill', () => {
    const sheet = wearing(suit({}));
    const planned = planD20(sheet, stealth, unspent, 'never');
    expect(planned.plan.mode).toBe('disadvantage');
    expect(planned.plan.ask).toBe(true);
    const acrobatics = planD20(sheet, { ...stealth, skill: 'acrobatics' }, unspent, 'never');
    expect(acrobatics.plan.mode).toBe('normal');
  });

  it('slows a wearer who is not strong enough by 10 feet', () => {
    const sheet = wearing(suit({ strength: 15 }));
    expect(deriveSheet(sheet).speed).toBe(20);
    const strong = {
      ...sheet,
      character: {
        ...sheet.character,
        abilities: sheet.character.abilities.map((row) => ({ ...row, base: 15 })),
      },
    };
    expect(deriveSheet(strong).speed).toBe(30);
  });

  it('gives an untrained wearer Disadvantage on Strength and Dexterity tests', () => {
    const sheet = wearing(suit({ stealthDisadvantage: false }), {
      training: { armourTypes: [], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
    });
    const effects = liveEffects(sheet);
    expect(effectRollBonus(effects, ['save'], 'DEX').mode).toBe('disadvantage');
    expect(effectRollBonus(effects, ['attack_roll'], 'STR').mode).toBe('disadvantage');
    expect(effectRollBonus(effects, ['save'], 'WIS').mode).toBe('normal');
  });

  it('keeps the Defense bonus for a character in armour', () => {
    const defense = sheetEffect({
      armourClass: {
        kind: 'bonus',
        base: 1,
        abilities: [],
        requiresNoArmour: false,
        requiresNoShield: false,
        requiresNoHeavyArmour: false,
        requiresArmour: true,
      },
    });
    expect(deriveSheet(wearing(suit({}), { effects: [defense] })).armourClass).toBe(19);
    expect(deriveSheet(sheetWith({ effects: [defense] })).armourClass).toBe(10);
  });
});

describe('conditions', () => {
  it('gives a Poisoned character Disadvantage on attacks and checks, not saves', () => {
    const effects = liveEffects(suffering('poisoned'));
    expect(effectRollBonus(effects, ['attack_roll', 'weapon_attack'], 'STR').mode).toBe('disadvantage');
    expect(effectRollBonus(effects, ['ability_check', 'skill_check'], 'WIS').mode).toBe('disadvantage');
    expect(effectRollBonus(effects, ['save'], 'CON').mode).toBe('normal');
  });

  it('names the condition in the reader language', () => {
    const sheet = suffering('poisoned');
    const { preview } = planD20(sheet, stealth, unspent, 'never');
    const es = (message: Parameters<typeof translate>[1]) => translate(ES, message);
    expect(reasonFor(sheet, 'disadvantage', 'skill_check', preview, 'never', es)).toContain(
      ES['condition.poisoned'],
    );
  });

  it('leaves a Restrained character no Speed', () => {
    const flying = sheetEffect({ speeds: [{ kind: 'fly', delta: 0, fixed: 60 }] });
    const derived = deriveSheet({ ...suffering('restrained'), effects: [flying] });
    expect(derived.speeds).toEqual([
      { kind: 'walk', value: 0 },
      { kind: 'fly', value: 0 },
    ]);
  });

  it('says a Paralyzed character fails Strength and Dexterity saves', () => {
    const notes = effectRollBonus(liveEffects(suffering('paralyzed')), ['save'], 'DEX').notes;
    expect(notes.map((note) => translate(EN, note))).toEqual([
      'Paralyzed: this save fails automatically',
    ]);
  });
});

describe('fighting styles', () => {
  const archery = sheetEffect({
    rollModifiers: [
      {
        id: 1,
        scope: 'weapon_attack',
        ability: null,
        kind: 'flat',
        amount: 2,
        dice: null,
        damageType: null,
        trigger: null,
        basis: null,
        multiplier: { numerator: 1, denominator: 1 },
        when: null,
        limit: 'none',
        weaponRange: 'ranged',
      },
    ],
  });

  it('adds Archery to ranged weapons only', () => {
    const sheet = sheetWith({ effects: [archery] });
    const bow = action({ steps: [step({ ability: 'DEX', weaponRange: 'ranged' })] });
    const sword = action({ steps: [step({ ability: 'STR', weaponRange: 'melee' })] });
    expect(hitBonus(sheet, bow)).toBe(4);
    expect(hitBonus(sheet, sword)).toBe(2);
  });

  it('counts a 1 or 2 as a 3 with Great Weapon Fighting in two hands', () => {
    const sheet = sheetWith({ effects: [sheetEffect({ weaponStyle: { twoHandedMinimum: 3 } })] });
    const swing = (twoHanded: boolean) => {
      const attack = step({
        ability: 'STR',
        twoHanded,
        damage: [{ dice: '2d6', type: 'slashing' }],
      });
      const env = {
        random: () => 0,
        t: (message: Parameters<typeof translate>[1]) => translate(EN, message),
        now: () => 0,
        render: () => 'Greatsword',
        why: null,
      };
      const outcome = damageOutcome(sheet, action(), attack, unspent, env as never);
      return outcome.entries[0]?.total;
    };
    expect(swing(true)).toBe(6);
    expect(swing(false)).toBe(2);
  });
});
