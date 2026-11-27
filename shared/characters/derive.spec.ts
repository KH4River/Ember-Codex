import { characterFixture } from '../testing/character-fixture';

import {
  abilityModifier,
  applyClassSavingThrows,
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
});
