import type { Translate } from '../packs/diagnostics';
import { d20Faces } from './advantage';
import type { RandomSource } from './combat';

export interface RollDie {
  sides: number;
  value: number;
  /** Of two d20s, the one that stands out. */
  kept?: boolean;
  /** False keeps a die on the card but out of the sum. */
  counted?: boolean;
}

/** A second roll the same click produced: an attack's damage, one line per
 *  damage type. */
export interface RollLine {
  label: string;
  dice: RollDie[];
  modifier: number;
  total: number;
}

/** How long the faces tumble before they settle: this many new faces, this far
 *  apart. */
export const ROLL_TICK_MS = 50;
export const ROLL_TICKS = 20;

/** What the dice banner shows: the faces, the modifier that brings them to
 *  the total, and the number they add up to. The animation only changes the
 *  faces on screen. */
export interface RollDisplay {
  label: string;
  dice: RollDie[];
  /** The total minus the faces: the character's bonus, an effect's bonus and
   *  any dice a rider contributed, in one number that keeps the sum honest. */
  modifier: number;
  total: number;
  extra: RollLine[];
  /** Why there are two dice. */
  why?: string;
}

export function d20Dice(roll: { dice: number[]; natural: number }): RollDie[] {
  if (roll.dice.length === 1) return [{ sides: 20, value: roll.natural }];
  return d20Faces(roll).map((face) => ({ sides: 20, ...face }));
}

export function diceSum(dice: readonly RollDie[]): number {
  return dice
    .filter((die) => die.counted !== false)
    .reduce((sum, die) => sum + die.value, 0);
}

export function d20Formula(diceCount: number): string {
  if (diceCount > 1) return '2d20';
  return 'd20';
}

export function diceSides(formula: string): number {
  const match = /d(\d+)/i.exec(formula);
  if (match === null) return 20;
  return Number(match[1]);
}

export function randomFace(sides: number, random: RandomSource): number {
  return 1 + Math.floor(random() * sides);
}

/** A damage line mid-tumble: same dice, new faces. */
export function tumbles(line: RollLine, random: RandomSource): RollLine {
  return {
    ...line,
    dice: line.dice.map((die) => ({ ...die, value: randomFace(die.sides, random) })),
  };
}

/** The dice row is hidden from a screen reader, so this line says it. */
export function spokenPair(dice: readonly RollDie[], t: Translate): string {
  const kept = dice.find((die) => die.counted)?.value ?? 0;
  const other = dice.find((die) => die.counted === false)?.value ?? kept;
  return t({ key: 'advantage.keptOther', values: { kept, other } });
}
