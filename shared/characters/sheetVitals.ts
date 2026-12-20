import { deriveSheet } from './derive';
import { hpStatus } from './sheetViews';
import type { SheetData, SheetDerived } from '../models/Sheet';

/** The numbers the top of the sheet shows, and which of them the player set
 *  by hand. A view that has already derived the sheet passes that in. */
export function vitals(sheet: SheetData, derived: SheetDerived = deriveSheet(sheet)) {
  const hp = sheet.character.hp;
  const rules = sheet.character.rules;
  return {
    hp: hp.current,
    max: hp.max,
    temp: hp.temp,
    bloodied: hpStatus(sheet) === 'bloodied',
    armourClass: derived.armourClass,
    armourClassManual: (rules.armourClassOverride ?? null) !== null,
    initiative: derived.initiative,
    speed: derived.speed,
    proficiencyBonus: derived.proficiencyBonus,
    speedManual: (rules.speedOverride ?? null) !== null,
  };
}
