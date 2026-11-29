import { characterFixture } from '../testing/character-fixture';
import type { SheetData } from '../models/Sheet';

import {
  abilityModifier,
  applyClassSavingThrows,
  deriveSheet,
  derivedHpMax,
  derivedHpMaxForClasses,
  effectiveAbilityScore,
} from './derive';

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
      uses: [],
      spellSlots: [],
      rollLog: [],
      skills: [
        { ref: 'my-homebrew/skyriding', name: 'Skyriding', ability: 'DEX' },
        { ref: 'pack/athletics', name: 'Athletics', ability: 'STR' },
        { ref: 'pack/perception', name: 'Perception', ability: 'WIS' },
      ],
      classes: [
        { ref: 'my-homebrew/fighter', name: 'Fighter', level: 4, spellcastingAbility: null },
        {
          ref: 'my-homebrew/star-priest',
          name: 'Star Priest',
          level: 1,
          spellcastingAbility: 'WIS',
        },
      ],
      items: [
        {
          ref: 'pack/chain-shirt',
          name: 'Chain Shirt',
          armour: { type: 'medium', baseAc: 13, maxDexBonus: 2, stealthDisadvantage: false },
        },
        {
          ref: 'pack/shield',
          name: 'Shield',
          armour: { type: 'shield', baseAc: 2, maxDexBonus: null, stealthDisadvantage: false },
        },
      ],
      speed: 30,
      useDetails: [],
      spellSlotMax: [],
    };

    const derived = deriveSheet(sheet);

    expect(derived.proficiencyBonus).toBe(3);
    expect(derived.armourClass).toBe(17);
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
});
