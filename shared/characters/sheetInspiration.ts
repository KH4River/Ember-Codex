import type { SheetData } from '../models/Sheet';

/** Heroic Inspiration is held or not: this gives it, or spends it. */
export function toggleInspiration(sheet: SheetData): SheetData {
  return { ...sheet, character: { ...sheet.character, inspiration: !sheet.character.inspiration } };
}
