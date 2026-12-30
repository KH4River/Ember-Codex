import { rollDice, type RandomSource } from '../characters/combat';
import type { RollDisplay } from '../characters/sheetDice';

/** Dice rolled by hand, with no character: what the Dice screen holds and what
 *  each of its presses does. Nothing here is stored. */

const USUAL_SIDES: readonly number[] = [4, 6, 8, 10, 12, 20, 100];
const MOST_OF_A_SIZE = 100;
const FEWEST_SIDES = 2;
const MOST_SIDES = 1000;
const MOST_MODIFIER = 100;
const KEPT_ROLLS = 5;

export interface DiceRow {
  sides: number;
  count: number;
}

export interface FreeRollState {
  /** Sizes added by hand. */
  custom: number[];
  counts: Record<number, number>;
  modifier: number;
  /** Newest first. */
  history: RollDisplay[];
}

export function emptyFreeRoll(): FreeRollState {
  return { custom: [], counts: {}, modifier: 0, history: [] };
}

/** Every size on offer, smallest first, with how many of it are picked. */
export function diceRows(state: FreeRollState): DiceRow[] {
  return [...USUAL_SIDES, ...state.custom]
    .sort((left, right) => left - right)
    .map((sides) => ({ sides, count: state.counts[sides] ?? 0 }));
}

export function addDie(state: FreeRollState, sides: number): FreeRollState {
  return withCount(state, sides, (state.counts[sides] ?? 0) + 1);
}

export function removeDie(state: FreeRollState, sides: number): FreeRollState {
  return withCount(state, sides, (state.counts[sides] ?? 0) - 1);
}

function withCount(state: FreeRollState, sides: number, count: number): FreeRollState {
  const held = Math.min(MOST_OF_A_SIZE, Math.max(0, count));
  return { ...state, counts: { ...state.counts, [sides]: held } };
}

/** The number of sides typed for a custom die, or null when it is not one. */
export function parseSides(text: string): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null;
  const sides = Number(text);
  if (sides < FEWEST_SIDES || sides > MOST_SIDES) return null;
  return sides;
}

export function addCustomDie(state: FreeRollState, text: string): FreeRollState {
  const sides = parseSides(text);
  if (sides === null) return state;
  if (USUAL_SIDES.includes(sides) || state.custom.includes(sides)) return addDie(state, sides);
  return addDie({ ...state, custom: [...state.custom, sides] }, sides);
}

export function changeModifier(state: FreeRollState, step: number): FreeRollState {
  const modifier = Math.min(MOST_MODIFIER, Math.max(-MOST_MODIFIER, state.modifier + step));
  return { ...state, modifier };
}

function picked(state: FreeRollState): DiceRow[] {
  return diceRows(state).filter((row) => row.count > 0);
}

/** `2d6 + 1d20 - 1`, or nothing while no die is picked. */
export function poolFormula(state: FreeRollState): string {
  const dice = picked(state)
    .map((row) => `${row.count}d${row.sides}`)
    .join(' + ');
  if (dice === '' || state.modifier === 0) return dice;
  if (state.modifier < 0) return `${dice} - ${-state.modifier}`;
  return `${dice} + ${state.modifier}`;
}

export function rollPool(state: FreeRollState, random: RandomSource = Math.random): FreeRollState {
  const rows = picked(state);
  if (rows.length === 0) return state;
  const dice = rows.flatMap((row) => rollRow(row, random));
  const total = dice.reduce((sum, die) => sum + die.value, state.modifier);
  const roll = { label: poolFormula(state), dice, modifier: state.modifier, total, extra: [] };
  return { ...state, history: [roll, ...state.history].slice(0, KEPT_ROLLS) };
}

function rollRow({ sides, count }: DiceRow, random: RandomSource): RollDisplay['dice'] {
  // A count and a size held by the state always make a formula that reads.
  const rolled = rollDice(`${count}d${sides}`, random)!;
  return rolled.dice.map((value) => ({ sides, value }));
}

/** The rolls to list: the newest is held back until its dice settle. */
export function loggedRolls(state: FreeRollState, rolling: boolean): RollDisplay[] {
  if (rolling) return state.history.slice(1);
  return state.history;
}

export function rollLine(roll: RollDisplay): string {
  return `${roll.label} → ${roll.total}`;
}
