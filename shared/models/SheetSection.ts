/** The parts of a sheet, in the order they are offered. */
export const SHEET_SECTIONS = [
  'actions',
  'spells',
  'abilities',
  'features',
  'inventory',
  'character',
] as const;

export type SheetSection = (typeof SHEET_SECTIONS)[number];

/** The two sections a sheet's bar carries, in bar order. */
export type SheetShortcuts = readonly [SheetSection, SheetSection];

export function isSheetSection(value: unknown): value is SheetSection {
  return (SHEET_SECTIONS as readonly unknown[]).includes(value);
}
