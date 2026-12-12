import { adjustDeathSave } from '../../../shared/characters/sheetHp';
import type { SheetData } from '../../../shared/models/Sheet';

/** Tapping a pip sets the count to it; tapping the last filled one empties it,
 *  so a mistake can be taken back. */
export function setDeathSaves(
  sheet: SheetData,
  result: 'success' | 'failure',
  pip: number
): SheetData {
  const count = countOf(sheet, result);
  if (pip <= count) {
    let target = pip;
    if (pip === count) {
      target = pip - 1;
    }
    return adjustDeathSave(sheet, result, target - count);
  }
  let next = sheet;
  for (let at = count; at < pip; at += 1) {
    next = adjustDeathSave(next, result, 1);
  }
  return next;
}

function countOf(sheet: SheetData, result: 'success' | 'failure'): number {
  if (result === 'success') {
    return sheet.combat.deathSaveSuccesses;
  }
  return sheet.combat.deathSaveFailures;
}
