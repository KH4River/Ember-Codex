import type { AbilityCode, PackDuration } from '../models/ContentPack';
import type { PackResourceTerm } from '../models/Sheet';
import type { ActiveEffect, CombatState } from '../models/Sheet';
import type { CharacterCondition } from '../models/Character';

/** Pure combat maths. No Angular, no SQL, no network: a future transport can
 *  run the same functions on a host. Randomness is injected so a roll can be
 *  reproduced from its seed. */

export type RandomSource = () => number;

export interface SeedSource {
  seed: string;
  random: RandomSource;
}

/** A small deterministic generator for a shared roll. */
export function seededRandom(seed: string): RandomSource {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface DiceRoll {
  dice: number[];
  total: number;
}

/** `2d6+3` or `d20`. Returns null for a formula this build cannot parse; the
 *  caller shows it as a manual note instead of losing the action. */
export function rollDice(
  formula: string,
  random: RandomSource = Math.random,
): DiceRoll | null {
  const match = /^\s*(\d*)d(\d+)\s*([+-]\s*\d+)?\s*$/i.exec(formula);
  if (match === null) return null;
  const count = match[1] === '' ? 1 : Number(match[1]);
  const sides = Number(match[2]);
  if (!Number.isInteger(count) || count < 1 || count > 100) return null;
  if (!Number.isInteger(sides) || sides < 2) return null;
  const modifier = match[3] === undefined ? 0 : Number(match[3].replace(/\s+/g, ''));
  const dice: number[] = [];
  for (let index = 0; index < count; index++) {
    dice.push(1 + Math.floor(clamp(random()) * sides));
  }
  return { dice, total: dice.reduce((sum, value) => sum + value, 0) + modifier };
}

function clamp(value: number): number {
  return Math.min(0.999999, Math.max(0, value));
}

export interface D20Roll extends DiceRoll {
  natural: number;
  advantage: boolean;
  disadvantage: boolean;
}

/** Rolls one or two d20s and keeps the appropriate die. */
export function rollD20(
  modifier: number,
  mode: 'normal' | 'advantage' | 'disadvantage' = 'normal',
  random: RandomSource = Math.random,
): D20Roll {
  const first = 1 + Math.floor(clamp(random()) * 20);
  if (mode === 'normal') {
    return {
      dice: [first],
      natural: first,
      total: first + modifier,
      advantage: false,
      disadvantage: false,
    };
  }
  const second = 1 + Math.floor(clamp(random()) * 20);
  const natural = mode === 'advantage' ? Math.max(first, second) : Math.min(first, second);
  return {
    dice: [first, second],
    natural,
    total: natural + modifier,
    advantage: mode === 'advantage',
    disadvantage: mode === 'disadvantage',
  };
}

/** 1 minute = 10 rounds, 1 hour = 600 rounds. A duration that does not tick
 *  returns null. */
export function durationToRounds(duration: PackDuration): number | null {
  if (duration.amount === undefined) return null;
  if (duration.kind === 'rounds') return duration.amount;
  if (duration.kind === 'minutes') return duration.amount * 10;
  if (duration.kind === 'hours') return duration.amount * 600;
  return null;
}

export interface TickResult {
  remaining: ActiveEffect[];
  expired: ActiveEffect[];
}

/** A turn boundary ticks only the effects that name it. Effects with no
 *  remaining count (until rest, manual) are never removed by a tick. */
export function tickEffects(
  effects: readonly ActiveEffect[],
  boundary: 'turn_start' | 'turn_end',
  log: (message: string) => void = () => undefined,
): TickResult {
  const remaining: ActiveEffect[] = [];
  const expired: ActiveEffect[] = [];
  for (const effect of effects) {
    if (effect.expiresOn !== boundary || effect.remaining === null) {
      remaining.push(effect);
      continue;
    }
    const next = effect.remaining - 1;
    if (next > 0) {
      remaining.push({ ...effect, remaining: next });
      continue;
    }
    expired.push(effect);
    log(`${effect.name} ended.`);
  }
  return { remaining, expired };
}

export interface ConditionTickResult {
  remaining: CharacterCondition[];
  expired: CharacterCondition[];
}

/** A timed condition has no expiry boundary of its own, so the end of a turn
 *  is the one tick that decrements it. An untimed condition is kept. */
export function tickConditions(
  conditions: readonly CharacterCondition[],
): ConditionTickResult {
  const remaining: CharacterCondition[] = [];
  const expired: CharacterCondition[] = [];
  for (const condition of conditions) {
    if (condition.remainingRounds === null) {
      remaining.push(condition);
      continue;
    }
    const next = condition.remainingRounds - 1;
    if (next > 0) {
      remaining.push({ ...condition, remainingRounds: next });
      continue;
    }
    expired.push(condition);
  }
  return { remaining, expired };
}

/** The player controls the round and turn counters. */
export function nextTurn(state: CombatState): CombatState {
  return { ...state, turn: state.turn + 1 };
}

export function nextRound(state: CombatState): CombatState {
  return { ...state, round: state.round + 1, turn: 0 };
}

/** DC = max(10, floor(damage / 2)), never below 10. */
export function concentrationSaveDc(damage: number): number {
  return Math.max(10, Math.floor(damage / 2));
}

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export interface ResourceContext {
  classLevel: (classRef: string) => number;
  characterLevel: number;
  abilityModifier: (ability: AbilityCode) => number;
  proficiencyBonus: number;
}

/** The sum of a resource's terms, or null when one term is manual and the
 *  player must type the maximum. */
export function resourceMax(
  terms: readonly PackResourceTerm[],
  context: ResourceContext,
): number | null {
  let total = 0;
  for (const term of terms) {
    const multiplier = term.multiplier ?? 1;
    if (term.kind === 'manual') return null;
    if (term.kind === 'constant') total += (term.amount ?? 0) * multiplier;
    if (term.kind === 'class_level') {
      const classRef = term.class ?? '';
      total += context.classLevel(classRef) * multiplier;
    }
    if (term.kind === 'character_level') total += context.characterLevel * multiplier;
    if (term.kind === 'half_level') {
      const classRef = term.class ?? '';
      total += Math.floor(context.classLevel(classRef) / 2) * multiplier;
    }
    if (term.kind === 'ability_modifier') {
      const ability = term.ability;
      if (ability !== undefined) total += context.abilityModifier(ability) * multiplier;
    }
    if (term.kind === 'proficiency_bonus') total += context.proficiencyBonus * multiplier;
  }
  return Math.max(0, total);
}

/** The uses a resource has at the level its owner reached. A table wins over
 *  the terms, and `minimum` floors either result. */
export function resourceTotal(
  resource: {
    terms: readonly PackResourceTerm[];
    maxByLevel: readonly { level: number; max: number }[];
    minimum: number;
    level: number;
  },
  context: ResourceContext,
): number | null {
  const table = usesAtLevel(resource.maxByLevel, resource.level);
  if (table !== null) return Math.max(table, resource.minimum);
  const terms = resourceMax(resource.terms, context);
  if (terms === null) return null;
  return Math.max(terms, resource.minimum);
}

/** The highest row at or below the reached level, as the progression tables
 *  are read. */
function usesAtLevel(
  rows: readonly { level: number; max: number }[],
  level: number,
): number | null {
  let best: { level: number; max: number } | null = null;
  for (const row of rows) {
    if (row.level > level) continue;
    if (best === null || row.level > best.level) best = row;
  }
  return best?.max ?? null;
}

/** A recovery is either all or a fixed amount. */
export function recoveredUses(
  spent: number,
  amount: number | null | undefined,
): number {
  if (amount === null || amount === undefined) return 0;
  return Math.max(0, spent - amount);
}

export interface DeathSaveCounts {
  successes: number;
  failures: number;
}

export interface DeathSaveOutcome extends DeathSaveCounts {
  /** Hit points regained by a natural 20; 0 otherwise. */
  hitPoints: number;
  /** What the log says happened. */
  label: string;
}

/** The DC is always 10 and no ability applies. Three successes stabilise, three
 *  failures kill, a natural 20 brings the character back at 1 hit point, and a
 *  natural 1 counts as two failures. */
export function resolveDeathSave(
  counts: DeathSaveCounts,
  roll: D20Roll,
): DeathSaveOutcome {
  if (roll.natural === 20) {
    return {
      successes: 0,
      failures: 0,
      hitPoints: 1,
      label: 'Natural 20: back at 1 hit point',
    };
  }
  if (roll.natural === 1) {
    return {
      successes: counts.successes,
      failures: cappedSaves(counts.failures + 2),
      hitPoints: 0,
      label: 'Natural 1: two failures',
    };
  }
  if (roll.total >= 10) {
    const successes = cappedSaves(counts.successes + 1);
    let label = 'Success';
    if (successes >= 3) label = 'Stable';
    return {
      successes,
      failures: counts.failures,
      hitPoints: 0,
      label,
    };
  }
  const failures = cappedSaves(counts.failures + 1);
  let label = 'Failure';
  if (failures >= 3) label = 'Dead';
  return {
    successes: counts.successes,
    failures,
    hitPoints: 0,
    label,
  };
}

/** The manual buttons move the same counters, so a table that rolled its own
 *  dice records the result without the app deciding it. Damage taken while
 *  stable restarts the saves; the successes do not survive it. */
export function recordDeathSave(
  counts: DeathSaveCounts,
  result: 'success' | 'failure',
): DeathSaveCounts {
  if (result === 'success') {
    return {
      successes: cappedSaves(counts.successes + 1),
      failures: counts.failures,
    };
  }
  let successes = counts.successes;
  if (successes >= 3) successes = 0;
  return { successes, failures: cappedSaves(counts.failures + 1) };
}

/** Regaining any hit point ends the death saves. */
export function resetDeathSaves(): DeathSaveCounts {
  return { successes: 0, failures: 0 };
}

function cappedSaves(value: number): number {
  return Math.min(3, Math.max(0, value));
}
