import { effectiveAbilityScoreFor } from './derive';
import { ABILITY_CODES } from '../models/Character';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type {
  AbilityMethod,
  Character,
  CharacterAbility,
} from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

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

/** Assign the standard array by priority: the first ability named takes the
 *  highest score. Abilities the caller leaves out follow in the canonical
 *  ability order, so every row still gets one array value. */
export function assignStandardArrayByPriority(
  abilities: readonly CharacterAbility[],
  priority: readonly AbilityCode[],
): CharacterAbility[] {
  const order = [...priority, ...ABILITY_CODES].filter(
    (ability, index, all) =>
      all.indexOf(ability) === index &&
      abilities.some((entry) => entry.ability === ability),
  );
  const scores = new Map<AbilityCode, number>();
  order.forEach((ability, index) => {
    scores.set(ability, STANDARD_ARRAY[index] ?? STANDARD_ARRAY[STANDARD_ARRAY.length - 1]);
  });
  return abilities.map((entry) => ({
    ...entry,
    base: scores.get(entry.ability) ?? POINT_BUY_MIN,
  }));
}

/** Every point-buy score starts at 8, which spends nothing. */
export function blankPointBuy(abilities: readonly CharacterAbility[]): CharacterAbility[] {
  return abilities.map((entry) => ({ ...entry, base: POINT_BUY_MIN }));
}

/** A random source for the roll method. Injected so a spec can be
 *  deterministic without patching the global `Math.random`. */
export type RandomSource = () => number;

/** 4d6, drop the lowest: the 2024 random method. A source outside 0..1 is
 *  clamped to a real die face, so a caller cannot produce 2 or 19. */
export function rollAbilityScore(random: RandomSource = Math.random): number {
  const dice = [0, 0, 0, 0].map(() => rollDie(random));
  dice.sort((a, b) => a - b);
  const kept = dice.slice(1);
  return kept.reduce((sum, face) => sum + face, 0);
}

/** Six scores in ability order, each rolled with the same source. */
export function rollAbilityScores(random: RandomSource = Math.random): number[] {
  return ABILITY_CODES.map(() => rollAbilityScore(random));
}

function rollDie(random: RandomSource): number {
  return Math.min(6, Math.max(1, Math.floor(random() * 6) + 1));
}

type ScoreProblems = (scores: readonly number[], t: Translate) => string[];

const SCORE_PROBLEMS: Record<AbilityMethod, ScoreProblems> = {
  standard: standardArrayProblems,
  'point-buy': pointBuyProblems,
  manual: manualScoreProblems,
};

/** What the creation page still needs for this method, as noun phrases that
 *  read after "still needed:". Background increases and ability score
 *  improvements go on top of the generated scores and cannot take one above
 *  20. */
export function abilityScoreProblems(
  character: Character,
  method: AbilityMethod,
  t: Translate = defaultTranslate,
): string[] {
  const scores = character.abilities.map((entry) => entry.base);
  const problems = SCORE_PROBLEMS[method](scores, t);
  if (capExceeded(character)) {
    problems.push(t({ key: 'problem.ability.cap', values: { max: ABILITY_SCORE_MAX } }));
  }
  return problems;
}

function standardArrayProblems(scores: readonly number[], t: Translate): string[] {
  if (matchesStandardArray(scores)) return [];
  return [t({ key: 'problem.ability.standardArray' })];
}

function pointBuyProblems(scores: readonly number[], t: Translate): string[] {
  const spent = pointBuySpent(scores);
  if (spent === null) {
    return [
      t({
        key: 'problem.ability.pointBuyRange',
        values: { min: POINT_BUY_MIN, max: POINT_BUY_MAX },
      }),
    ];
  }
  if (spent > POINT_BUY_BUDGET) {
    return [t({ key: 'problem.ability.pointBuyBudget', values: { budget: POINT_BUY_BUDGET } })];
  }
  return [];
}

function manualScoreProblems(scores: readonly number[], t: Translate): string[] {
  if (scores.every((score) => Number.isInteger(score) && score >= 1 && score <= ABILITY_SCORE_MAX)) {
    return [];
  }
  return [t({ key: 'problem.ability.range', values: { max: ABILITY_SCORE_MAX } })];
}

function capExceeded(character: Character): boolean {
  return character.abilities.some(
    (ability) =>
      effectiveAbilityScoreFor(
        ability.ability,
        ability.base,
        character.backgroundAsi,
        character.asiBonuses,
      ) > ABILITY_SCORE_MAX,
  );
}
