import { deriveSheet } from '../../../shared/characters/derive';
import { hpStatus } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';

/** The numbers pinned at the top of the sheet. */
export function vitals(sheet: SheetData) {
  const derived = deriveSheet(sheet);
  const hp = sheet.character.hp;
  return {
    hp: hp.current,
    max: hp.max,
    temp: hp.temp,
    bloodied: hpStatus(sheet) === 'bloodied',
    armourClass: derived.armourClass,
    initiative: derived.initiative,
    speed: derived.speed,
  };
}
