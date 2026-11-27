import type { AbilityMethod, Character, CharacterAbility } from '../models/Character';

/** The 2024 Player's Handbook ability-score methods and their limits. The
 *  values here are the rules, so both the creation page and its validation
 *  read them from one place. */

export const ABILITY_SCORE_MAX = 20;

/** Standard Array: 15, 14, 13, 12, 10, 8, each assigned once. */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

/** Point Cost: 27 points, bought from 8 up to 15 before background bonuses. */
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_MIN = 8;
export const POINT_BUY_MAX = 15;

export const POINT_BUY_COSTS: Readonly<Record<number, number>> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

/** The cost of one purchased score, or null when it is not for sale. */
export function pointBuyCost(score: number): number | null {
  if (!Number.isInteger(score) || score < POINT_BUY_MIN || score > POINT_BUY_MAX) {
    return null;
  }
  return POINT_BUY_COSTS[score];
}

/** The budget a spread spends, or null when a score is outside 8..15. */
export function pointBuySpent(scores: readonly number[]): number | null {
  let total = 0;
  for (const score of scores) {
    const cost = pointBuyCost(score);
    if (cost === null) return null;
    total += cost;
  }
  return total;
}

/** The standard array is a set, not an order: each value exactly once. */
export function matchesStandardArray(scores: readonly number[]): boolean {
  if (scores.length !== STANDARD_ARRAY.length) return false;
  const wanted = [...STANDARD_ARRAY].sort((a, b) => a - b);
  const actual = [...scores].sort((a, b) => a - b);
  return actual.every((score, index) => score === wanted[index]);
}

/** Assign the standard array in the ability list's own order. */
export function assignStandardArray(
  abilities: readonly CharacterAbility[],
): CharacterAbility[] {
  return abilities.map((entry, index) => ({
    ...entry,
    base: STANDARD_ARRAY[index] ?? STANDARD_ARRAY[0],
  }));
}

/** Every point-buy score starts at 8, which spends nothing. */
export function blankPointBuy(abilities: readonly CharacterAbility[]): CharacterAbility[] {
  return abilities.map((entry) => ({ ...entry, base: POINT_BUY_MIN }));
}

type ScoreProblems = (scores: readonly number[]) => string[];

const SCORE_PROBLEMS: Record<AbilityMethod, ScoreProblems> = {
  standard: standardArrayProblems,
  'point-buy': pointBuyProblems,
  manual: manualScoreProblems,
};

/** What the creation page still needs for this method, as noun phrases that
 *  read after "still needed:". Background increases are applied on top of the
 *  generated scores and cannot take one above 20. */
export function abilityScoreProblems(
  character: Character,
  method: AbilityMethod,
): string[] {
  const scores = character.abilities.map((entry) => entry.base);
  const problems = SCORE_PROBLEMS[method](scores);
  if (backgroundCapExceeded(character)) {
    problems.push(`ability scores no higher than ${ABILITY_SCORE_MAX}`);
  }
  return problems;
}

function standardArrayProblems(scores: readonly number[]): string[] {
  if (matchesStandardArray(scores)) return [];
  return ['the standard array (15, 14, 13, 12, 10, 8) used once each'];
}

function pointBuyProblems(scores: readonly number[]): string[] {
  const spent = pointBuySpent(scores);
  if (spent === null) {
    return [`point-buy scores from ${POINT_BUY_MIN} to ${POINT_BUY_MAX}`];
  }
  if (spent > POINT_BUY_BUDGET) {
    return [`no more than ${POINT_BUY_BUDGET} point-buy points spent`];
  }
  return [];
}

function manualScoreProblems(scores: readonly number[]): string[] {
  if (scores.every((score) => Number.isInteger(score) && score >= 1 && score <= ABILITY_SCORE_MAX)) {
    return [];
  }
  return [`ability scores from 1 to ${ABILITY_SCORE_MAX}`];
}

function backgroundCapExceeded(character: Character): boolean {
  return character.abilities.some((ability) => {
    const bonus = character.backgroundAsi
      .filter((entry) => entry.ability === ability.ability)
      .reduce((sum, entry) => sum + entry.bonus, 0);
    return ability.base + bonus > ABILITY_SCORE_MAX;
  });
}
