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

/** `2d6+3`, `d20` or a flat `70`. Returns null for a formula this build cannot parse; the
 *  caller shows it as a manual note instead of losing the action. */
export function rollDice(
  formula: string,
  random: RandomSource = Math.random,
  /** A die that lands lower counts as this. */
  least = 1,
): DiceRoll | null {
  if (/^\s*\d+\s*$/.test(formula)) return { dice: [], total: Number(formula) };
  const match = /^\s*(\d*)d(\d+)\s*([+-]\s*\d+)?\s*$/i.exec(formula);
  if (match === null) return null;
  const count = match[1] === '' ? 1 : Number(match[1]);
  const sides = Number(match[2]);
  if (!Number.isInteger(count) || count < 1 || count > 100) return null;
  if (!Number.isInteger(sides) || sides < 2) return null;
  const modifier = match[3] === undefined ? 0 : Number(match[3].replace(/\s+/g, ''));
  const dice: number[] = [];
  for (let index = 0; index < count; index++) {
    dice.push(Math.max(least, 1 + Math.floor(clamp(random()) * sides)));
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
  /** A 1 was rolled again. */
  rerolled?: true;
  /** The die came up lower than what it counts as. */
  raised?: true;
}

/** What a trait does to the d20s themselves. */
export interface D20Rules {
  /** One die that comes up 1 is rolled again, and the new roll stands. */
  rerollOne?: boolean;
  /** A lower die counts as this. */
  least?: number;
}

/** Rolls one or two d20s and keeps the appropriate die. */
export function rollD20(
  modifier: number,
  mode: 'normal' | 'advantage' | 'disadvantage' = 'normal',
  random: RandomSource = Math.random,
  rules: D20Rules = {},
): D20Roll {
  const least = rules.least ?? 1;
  const faces = [rollFace(random)];
  if (mode !== 'normal') faces.push(rollFace(random));
  const one = faces.indexOf(1);
  const rerolled = rules.rerollOne === true && one !== -1;
  if (rerolled) faces[one] = rollFace(random);
  let kept = Math.max(...faces);
  if (mode === 'disadvantage') kept = Math.min(...faces);
  const natural = Math.max(least, kept);
  const roll: D20Roll = {
    dice: faces.map((face) => Math.max(least, face)),
    natural,
    total: natural + modifier,
    advantage: mode === 'advantage',
    disadvantage: mode === 'disadvantage',
  };
  if (rerolled) roll.rerolled = true;
  if (kept < least) roll.raised = true;
  return roll;
}

function rollFace(random: RandomSource): number {
  return 1 + Math.floor(clamp(random()) * 20);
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

/** The countable unit each edition prints, mapped to the kind the duration
 *  table stores. Both bundles are read because the content follows the UI
 *  language. */
const COUNTABLE_UNITS = new Map<string, 'rounds' | 'minutes' | 'hours'>([
  ['round', 'rounds'],
  ['rounds', 'rounds'],
  ['minute', 'minutes'],
  ['minutes', 'minutes'],
  ['hour', 'hours'],
  ['hours', 'hours'],
  ['asalto', 'rounds'],
  ['asaltos', 'rounds'],
  ['minuto', 'minutes'],
  ['minutos', 'minutes'],
  ['hora', 'hours'],
  ['horas', 'hours'],
]);

/** A spell prints its duration as prose ("Concentration, up to 1 minute",
 *  "Concentración, hasta 1 minuto"), while the state counts rounds. A
 *  countable unit becomes a countdown; the two open-ended shorthands keep
 *  their own kind, so they stay until the player ends them. Instantaneous has
 *  no duration at all. Days are the one unit the duration kind does not
 *  carry, so a day-long duration stays open-ended. */
export function durationFromProse(text: string): PackDuration | null {
  const prose = text.toLowerCase();
  if (prose.includes('until dispelled') || prose.includes('hasta que sea disipad')) {
    return { kind: 'until_dispelled' };
  }
  if (prose.includes('permanent') || prose.includes('permanente')) {
    return { kind: 'permanent' };
  }
  const match = /(\d+)\s*(round|minute|hour|asalto|minuto|hora)s?/i.exec(prose);
  if (match === null) return null;
  const amount = Number(match[1]);
  if (amount <= 0) return null;
  const kind = COUNTABLE_UNITS.get(match[2].toLowerCase());
  if (kind === undefined) return null;
  return { kind, amount, expiresOn: 'turn_end' };
}

/** An instantaneous spell resolves and is gone: nothing should be left on the
 *  sheet to count down or to end later. Reads the Spanish edition too. */
export function isInstantaneous(text: string): boolean {
  return /instantaneous|instant[áa]neo/i.test(text);
}

/** The rounds a printed duration comes to, or null when it never ticks. */
export function durationRoundsFromProse(text: string): number | null {
  const duration = durationFromProse(text);
  if (duration === null) return null;
  return durationToRounds(duration);
}

/** A stored count in the shape an effect step carries: one round per End turn. */
export function durationFromRounds(rounds: number): PackDuration {
  return { kind: 'rounds', amount: rounds, expiresOn: 'turn_end' };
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

/** The DC is 10 or half the damage taken (round down), whichever is higher,
 *  up to a maximum of 30. */
export function concentrationSaveDc(damage: number): number {
  return Math.min(30, Math.max(10, Math.floor(damage / 2)));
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

/** The uses a recovery restores, or null for "all". A term sum wins over the
 *  fixed amount, which is how Sorcerous Restoration is half a level. */
export function recoveryTotal(
  recovery:
    | { amount?: number; terms?: readonly PackResourceTerm[] }
    | undefined,
  context: ResourceContext,
): number | null {
  if (recovery === undefined) return null;
  if (recovery.terms !== undefined && recovery.terms.length > 0) {
    return resourceMax(recovery.terms, context);
  }
  if (recovery.amount === undefined) return null;
  return Math.max(0, recovery.amount);
}

export interface DeathSaveCounts {
  successes: number;
  failures: number;
}

/** What a death save came to, as a closed vocabulary: the view names it, so
 *  the rules code holds no English. */
export type DeathSaveCode =
  | 'natural20'
  | 'natural1'
  | 'success'
  | 'stable'
  | 'failure'
  | 'dead';

export interface DeathSaveOutcome extends DeathSaveCounts {
  /** Hit points regained by a natural 20; 0 otherwise. */
  hitPoints: number;
  code: DeathSaveCode;
}

export type DeathSaveState = 'rolling' | 'stable' | 'dead';

/** Three failures kill, three successes stabilize, and the save continues
 *  until one side reaches three. */
export function deathSaveState(counts: DeathSaveCounts): DeathSaveState {
  if (counts.failures >= 3) return 'dead';
  if (counts.successes >= 3) return 'stable';
  return 'rolling';
}

/** The DC is always 10 and no ability applies. Three successes stabilise, three
 *  failures kill, a natural 20 brings the character back at 1 hit point, and a
 *  natural 1 counts as two failures. */
export function resolveDeathSave(
  counts: DeathSaveCounts,
  roll: D20Roll,
  /** The lowest roll that counts as a 20. */
  twentyFrom = 20,
): DeathSaveOutcome {
  if (roll.natural >= twentyFrom) {
    return {
      successes: 0,
      failures: 0,
      hitPoints: 1,
      code: 'natural20',
    };
  }
  if (roll.natural === 1) {
    return {
      successes: counts.successes,
      failures: cappedSaves(counts.failures + 2),
      hitPoints: 0,
      code: 'natural1',
    };
  }
  if (roll.total >= 10) {
    const successes = cappedSaves(counts.successes + 1);
    let code: DeathSaveCode = 'success';
    if (successes >= 3) code = 'stable';
    return {
      successes,
      failures: counts.failures,
      hitPoints: 0,
      code,
    };
  }
  const failures = cappedSaves(counts.failures + 1);
  let code: DeathSaveCode = 'failure';
  if (failures >= 3) code = 'dead';
  return {
    successes: counts.successes,
    failures,
    hitPoints: 0,
    code,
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
