import { characterFixture } from '../testing/character-fixture';
import type { SheetData, SheetEffect } from '../models/Sheet';

import {
  abilityModifier,
  applyClassSavingThrows,
  criticalThreshold,
  deriveSheet,
  derivedHpMax,
  derivedHpMaxForClasses,
  effectRollBonus,
  effectiveAbilityScore,
} from './derive';

function effect(overrides: Partial<SheetEffect> = {}): SheetEffect {
  return {
    ref: 'test/effect',
    source: 'test/source',
    name: 'Test Effect',
    speedDelta: 0,
    darkvision: null,
    abilityModifiers: [],
    rollModifiers: [],
    critThreshold: null,
    weaponProperties: [],
    conditionModifiers: [],
    recharge: null,
    ...overrides,
  };
}

function basicSheet(overrides: Partial<SheetData> = {}): SheetData {
  return {
    character: characterFixture,
    resources: [],
    actions: [],
    activeEffects: [],
    concentration: null,
    combat: {
      round: 0,
      turn: 0,
      active: false,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
    },
    conditions: [],
    conditionContent: [],
    uses: [],
    spellSlots: [],
    rollLog: [],
    skills: [],
    classes: [],
    items: [],
    spells: [],
    features: [],
    effects: [],
    training: { armourTypes: [], weaponCategories: [], tools: [], languages: [] },
    speed: 30,
    useDetails: [],
    spellSlotMax: [],
    ...overrides,
  };
}

describe('derived character values', () => {
  it('adds background and ASI bonuses to the base score', () => {
    expect(effectiveAbilityScore(characterFixture, 'CON')).toBe(14);
    expect(effectiveAbilityScore(characterFixture, 'STR')).toBe(17);
  });

  it('uses the 2024 formula: level 1 is the die plus CON, later levels add half the die plus one', () => {
    expect(abilityModifier(14)).toBe(2);
    expect(derivedHpMax(characterFixture, 10, 1)).toBe(12);
    expect(derivedHpMax(characterFixture, 10, 4)).toBe(36);
  });

  it('takes the first class die and the fixed value for every other class level', () => {
    expect(
      derivedHpMaxForClasses(characterFixture, [
        { hitDie: 10, level: 4 },
        { hitDie: 8, level: 1 },
      ]),
    ).toBe(43);
  });

  it('takes saving-throw proficiency from the class, not the ability rows', () => {
    const abilities = applyClassSavingThrows(characterFixture.abilities, ['STR', 'CON']);

    expect(abilities.filter((entry) => entry.proficient).map((entry) => entry.ability)).toEqual([
      'STR',
      'CON',
    ]);
  });

  it('derives AC, saves, skills, initiative and spell DC from the sheet content', () => {
    const sheet: SheetData = {
      character: {
        ...characterFixture,
        items: [
          { item: 'pack/chain-shirt', quantity: 1, equipped: true, attuned: false },
          { item: 'pack/shield', quantity: 1, equipped: true, attuned: false },
        ],
        skills: [
          { skill: 'my-homebrew/skyriding', proficient: true, expertise: true },
          { skill: 'pack/athletics', proficient: false, expertise: false },
        ],
      },
      resources: [],
      actions: [],
      activeEffects: [],
      concentration: null,
      combat: {
        round: 0,
        turn: 0,
        active: false,
        deathSaveSuccesses: 0,
        deathSaveFailures: 0,
      },
      conditions: [],
      conditionContent: [],
      uses: [],
      spellSlots: [],
      rollLog: [],
      skills: [
        { ref: 'my-homebrew/skyriding', name: 'Skyriding', ability: 'DEX' },
        { ref: 'pack/athletics', name: 'Athletics', ability: 'STR' },
        { ref: 'pack/perception', name: 'Perception', ability: 'WIS' },
      ],
      classes: [
        {
          ref: 'my-homebrew/fighter',
          name: 'Fighter',
          level: 4,
          hitDie: 10,
          spellcastingAbility: null,
          castingProgression: 'none',
        },
        {
          ref: 'my-homebrew/star-priest',
          name: 'Star Priest',
          level: 1,
          hitDie: 8,
          spellcastingAbility: 'WIS',
          castingProgression: 'full',
        },
      ],
      items: [
        {
          ref: 'pack/chain-shirt',
          name: 'Chain Shirt',
          weight: 20,
          costCp: 5000,
          requiresAttunement: false,
          isMagicalItem: false,
          hasEffects: false,
          armour: { type: 'medium', baseAc: 13, maxDexBonus: 2, stealthDisadvantage: false },
          weapon: null,
        },
        {
          ref: 'pack/shield',
          name: 'Shield',
          weight: 6,
          costCp: 1000,
          requiresAttunement: false,
          isMagicalItem: false,
          hasEffects: false,
          armour: { type: 'shield', baseAc: 2, maxDexBonus: null, stealthDisadvantage: false },
          weapon: null,
        },
      ],
      spells: [],
      features: [],
      effects: [],
      training: { armourTypes: [], weaponCategories: [], tools: [], languages: [] },
      speed: 30,
      useDetails: [],
      spellSlotMax: [],
    };

    const derived = deriveSheet(sheet);

    expect(derived.proficiencyBonus).toBe(3);
    expect(derived.armourClass).toBe(17);
    expect(derived.armourClassBase).toBe(17);
    expect(derived.initiative).toBe(2);
    expect(derived.speed).toBe(30);
    expect(derived.saves.find((entry) => entry.ability === 'STR')).toMatchObject({
      proficient: true,
      modifier: 6,
    });
    expect(derived.skills.find((entry) => entry.ref === 'my-homebrew/skyriding')).toMatchObject({
      proficient: true,
      expertise: true,
      modifier: 8,
    });
    expect(derived.passives.find((entry) => entry.ref === 'pack/perception')?.value).toBe(11);
    expect(derived.spellcasting).toEqual([
      {
        class: 'my-homebrew/star-priest',
        className: 'Star Priest',
        ability: 'WIS',
        saveDc: 12,
        attackBonus: 4,
      },
    ]);
  });

  it('adds a speed effect to the species base, below a manual override', () => {
    const sheet = basicSheet({
      speed: 30,
      effects: [effect({ speedDelta: 5 })],
    });

    expect(deriveSheet(sheet).speed).toBe(35);
    expect(deriveSheet(sheet).speedBase).toBe(35);
    const overridden = deriveSheet({
      ...sheet,
      character: {
        ...sheet.character,
        rules: { ...sheet.character.rules, speedOverride: 25 },
      },
    });
    expect(overridden.speed).toBe(25);
    expect(overridden.speedBase).toBe(35);
  });

  it('keeps the derived armour class under a manual override', () => {
    const sheet = basicSheet();
    const base = deriveSheet(sheet).armourClass;
    const overridden = deriveSheet({
      ...sheet,
      character: {
        ...sheet.character,
        rules: { ...sheet.character.rules, armourClassOverride: base + 4 },
      },
    });

    expect(overridden.armourClass).toBe(base + 4);
    expect(overridden.armourClassBase).toBe(base);
  });

  it('moves ability scores, saves, skills and spell DC from an effect modifier', () => {
    const effects = [
      effect({
        abilityModifiers: [
          {
            ability: 'DEX',
            amount: 1,
            maxScore: 20,
            maxDelta: null,
            setsToPersonalMax: false,
          },
          {
            ability: 'WIS',
            amount: 1,
            maxScore: 20,
            maxDelta: null,
            setsToPersonalMax: false,
          },
        ],
      }),
    ];
    const sheet = basicSheet({
      effects,
      skills: [{ ref: 'my-homebrew/skyriding', name: 'Skyriding', ability: 'DEX' }],
      classes: [
        {
          ref: 'my-homebrew/star-priest',
          name: 'Star Priest',
          level: 1,
          hitDie: 8,
          spellcastingAbility: 'WIS',
          castingProgression: 'full',
        },
      ],
    });

    const derived = deriveSheet(sheet);

    expect(effectiveAbilityScore(sheet.character, 'DEX', effects)).toBe(17);
    expect(derived.saves.find((entry) => entry.ability === 'DEX')?.modifier).toBe(3);
    expect(derived.skills[0]).toMatchObject({ proficient: true, modifier: 6 });
    expect(derived.spellcasting[0]).toMatchObject({ saveDc: 13, attackBonus: 5 });
  });

  it('adds a roll modifier only to the scope it names', () => {
    const effects = [
      effect({
        rollModifiers: [
          {
            scope: 'ability_check',
            ability: null,
            kind: 'flat',
            amount: 1,
            dice: null,
            damageType: null,
            trigger: null,
          },
        ],
      }),
    ];

    expect(effectRollBonus(effects, ['attack_roll'], 'STR').modifier).toBe(0);
    expect(effectRollBonus(effects, ['ability_check'], 'STR').modifier).toBe(1);
  });

  it('reads advantage from an effect and cancels it against disadvantage', () => {
    const advantage = effect({
      rollModifiers: [
        {
          scope: 'initiative',
          ability: null,
          kind: 'advantage',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
        },
      ],
    });
    const disadvantage = effect({
      rollModifiers: [
        {
          scope: 'initiative',
          ability: null,
          kind: 'disadvantage',
          amount: 0,
          dice: null,
          damageType: null,
          trigger: null,
        },
      ],
    });

    expect(effectRollBonus([advantage], ['initiative'], null).mode).toBe('advantage');
    expect(effectRollBonus([advantage, disadvantage], ['initiative'], null).mode).toBe('normal');
    expect(criticalThreshold([effect({ critThreshold: 19 })])).toBe(19);
  });
});
