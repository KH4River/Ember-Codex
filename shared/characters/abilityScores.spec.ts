import type { Character } from '../models/Character';
import { characterFixture } from '../testing/character-fixture';

import {
  assignStandardArray,
  assignStandardArrayByPriority,
  matchesStandardArray,
  pointBuyCost,
  pointBuySpent,
  abilityScoreProblems,
  rollAbilityScore,
  rollAbilityScores,
} from './abilityScores';

describe('ability score methods', () => {
  it('prices point-buy scores as the 2024 rules do', () => {
    expect(pointBuyCost(8)).toBe(0);
    expect(pointBuyCost(13)).toBe(5);
    expect(pointBuyCost(14)).toBe(7);
    expect(pointBuyCost(15)).toBe(9);
    expect(pointBuyCost(7)).toBeNull();
    expect(pointBuyCost(16)).toBeNull();
  });

  it('spends 27 points on the standard array', () => {
    expect(pointBuySpent([15, 14, 13, 12, 10, 8])).toBe(27);
    expect(pointBuySpent([15, 15, 15, 8, 8, 8])).toBe(27);
  });

  it('rejects a spread with a score outside 8..15', () => {
    expect(pointBuySpent([16, 8, 8, 8, 8, 8])).toBeNull();
  });

  it('matches the standard array regardless of order', () => {
    expect(matchesStandardArray([8, 10, 12, 13, 14, 15])).toBe(true);
    expect(matchesStandardArray([15, 15, 13, 12, 10, 8])).toBe(false);
  });

  it('assigns the standard array in ability order', () => {
    expect(assignStandardArray(characterFixture.abilities).map((entry) => entry.base)).toEqual([
      15, 14, 13, 12, 10, 8,
    ]);
  });

  it('assigns the standard array by the named priority', () => {
    const ordered = assignStandardArrayByPriority(characterFixture.abilities, [
      'WIS',
      'CON',
      'STR',
    ]);
    expect(ordered.map((entry) => `${entry.ability}:${entry.base}`)).toEqual([
      'STR:13',
      'DEX:12',
      'CON:14',
      'INT:10',
      'WIS:15',
      'CHA:8',
    ]);
  });

  it('accepts a legal standard array and rejects a point-buy overspend', () => {
    expect(abilityScoreProblems(characterFixture, 'standard')).toEqual([]);

    const overspent: Character = {
      ...characterFixture,
      backgroundAsi: [],
      abilities: characterFixture.abilities.map((entry) => ({ ...entry, base: 15 })),
    };
    expect(abilityScoreProblems(overspent, 'point-buy')).toEqual([
      'no more than 27 point-buy points spent',
    ]);
  });

  it('rejects a background bonus that carries a score above 20', () => {
    const capped: Character = {
      ...characterFixture,
      abilities: characterFixture.abilities.map((entry) =>
        entry.ability === 'STR' ? { ...entry, base: 20 } : entry,
      ),
      backgroundAsi: [{ ability: 'STR', bonus: 2 }],
    };

    expect(abilityScoreProblems(capped, 'manual')).toEqual([
      'ability scores no higher than 20',
    ]);
  });

  it('rejects an ability score improvement that carries a score above 20', () => {
    const capped: Character = {
      ...characterFixture,
      abilities: characterFixture.abilities.map((entry) =>
        entry.ability === 'STR' ? { ...entry, base: 19 } : entry,
      ),
      backgroundAsi: [],
      asiBonuses: [{ class: 'test/fighter', level: 4, pickNo: 1, ability: 'STR', bonus: 2 }],
    };

    expect(abilityScoreProblems(capped, 'manual')).toEqual([
      'ability scores no higher than 20',
    ]);
  });
});

/** A source that returns the given die faces in order, so a roll is a known
 *  number rather than a lucky one. */
function scriptedRandom(faces: readonly number[]): () => number {
  let index = 0;
  return () => {
    const face = faces[index] ?? 1;
    index += 1;
    return (face - 0.5) / 6;
  };
}

describe('rolled ability scores', () => {
  it('keeps the best three of four d6', () => {
    expect(rollAbilityScore(scriptedRandom([1, 2, 3, 4]))).toBe(9);
    expect(rollAbilityScore(scriptedRandom([6, 6, 6, 1]))).toBe(18);
  });

  it('fills six scores in ability order', () => {
    expect(rollAbilityScores(scriptedRandom(new Array(24).fill(3)))).toEqual([
      9, 9, 9, 9, 9, 9,
    ]);
  });

  it('clamps a source outside the die range to a real face', () => {
    expect(rollAbilityScore(() => 5)).toBe(18);
    expect(rollAbilityScore(() => -1)).toBe(3);
  });
});
