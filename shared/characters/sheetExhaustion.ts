import type { CharacterCondition } from '../models/Character';
import type { SheetData } from '../models/Sheet';

/** Exhaustion is one condition row whose `severity` is the level. The seed
 *  row is global, so its ref is the bare slug. */
export const EXHAUSTION = 'exhaustion';

/** A character dies at this level. */
export const FATAL_EXHAUSTION = 6;

/** Each level takes 2 off every D20 Test and 5 feet off the Speed. */
const D20_PER_LEVEL = 2;
const FEET_PER_LEVEL = 5;

export function exhaustionLevel(conditions: readonly CharacterCondition[]): number {
  const row = conditions.find((entry) => entry.condition === EXHAUSTION);
  if (row === undefined) return 0;
  return row.severity;
}

/** What a D20 Test loses to exhaustion, as a number to subtract. */
export function exhaustionPenalty(sheet: SheetData): number {
  return exhaustionLevel(sheet.conditions) * D20_PER_LEVEL;
}

/** What the Speed loses to exhaustion, in feet. */
export function exhaustionSpeedPenalty(sheet: SheetData): number {
  return exhaustionLevel(sheet.conditions) * FEET_PER_LEVEL;
}

/** One more level, up to the fatal one. */
export function raisedExhaustion(conditions: readonly CharacterCondition[]): CharacterCondition[] {
  return conditions.map((entry) => {
    if (entry.condition !== EXHAUSTION) return entry;
    return { ...entry, severity: Math.min(FATAL_EXHAUSTION, entry.severity + 1) };
  });
}

/** One level less; the condition ends when the level reaches 0. */
export function loweredExhaustion(conditions: readonly CharacterCondition[]): CharacterCondition[] {
  const lowered = conditions.map((entry) => {
    if (entry.condition !== EXHAUSTION) return entry;
    return { ...entry, severity: entry.severity - 1 };
  });
  return lowered.filter((entry) => entry.severity > 0);
}
