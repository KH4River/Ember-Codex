import type { HitDieSides, HitDiceSpent } from '../models/Character';
import type { SheetData } from '../models/Sheet';

export const HIT_DIE_SIDES: readonly HitDieSides[] = [6, 8, 10, 12];

/** The dice a short rest is asked to spend, by size. */
export type HitDiceSpend = Partial<Record<HitDieSides, number>>;

/** One die size: the dice the classes give, how many are spent, how many are left. */
export interface HitDicePoolRow {
  sides: HitDieSides;
  total: number;
  spent: number;
  left: number;
}

/** A pool per die size. Each class adds its level to the size of its own die,
 *  and a size no class uses has no row. */
export function hitDicePool(sheet: SheetData): HitDicePoolRow[] {
  const spent: HitDiceSpent = sheet.character.hp.hitDiceSpent ?? {};
  const rows: HitDicePoolRow[] = [];
  for (const sides of HIT_DIE_SIDES) {
    const total = sheet.classes
      .filter((entry) => entry.hitDie === sides)
      .reduce((sum, entry) => sum + entry.level, 0);
    if (total === 0) continue;
    const used = Math.min(total, spent[sides] ?? 0);
    rows.push({ sides, total, spent: used, left: total - used });
  }
  return rows;
}

/** The dice left across every size. */
export function hitDiceLeft(sheet: SheetData): number {
  return hitDicePool(sheet).reduce((sum, row) => sum + row.left, 0);
}

/** The dice of a heal step that spends one of the character's Hit Point Dice. */
export const HIT_DIE = 'HIT_DIE';

/** One die of the biggest size with any left; null when all are spent. */
export function biggestHitDie(sheet: SheetData): HitDiceSpend | null {
  const row = hitDicePool(sheet)
    .filter((entry) => entry.left > 0)
    .at(-1);
  if (row === undefined) return null;
  return { [row.sides]: 1 };
}

/** The request cut down to what the pool has: whole numbers, no size
 *  without dice, none below 1. */
export function affordableSpend(sheet: SheetData, request: HitDiceSpend): HitDiceSpend {
  const spend: HitDiceSpend = {};
  for (const row of hitDicePool(sheet)) {
    const count = Math.min(row.left, Math.floor(request[row.sides] ?? 0));
    if (count > 0) spend[row.sides] = count;
  }
  return spend;
}

export function spendTotal(spend: HitDiceSpend): number {
  return HIT_DIE_SIDES.reduce((sum, sides) => sum + (spend[sides] ?? 0), 0);
}

/** The spent counts after a spend. */
export function withSpent(spent: HitDiceSpent | undefined, spend: HitDiceSpend): HitDiceSpent {
  const next: HitDiceSpent = { ...spent };
  for (const sides of HIT_DIE_SIDES) {
    const count = spend[sides] ?? 0;
    if (count > 0) next[sides] = (next[sides] ?? 0) + count;
  }
  return next;
}
