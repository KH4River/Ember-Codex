import type { SheetData } from '../models/Sheet';
import { SHEET_SECTIONS, type SheetSection, type SheetShortcuts } from '../models/SheetSection';
import { deriveSheet } from './derive';
import { canCast } from './sheetViews';

/** Shortcut 1, shortcut 2 and the third page. */
export type PageIndex = 0 | 1 | 2;

export function sheetSections(sheet: SheetData): SheetSection[] {
  const casts = canCast(sheet, deriveSheet(sheet));
  return SHEET_SECTIONS.filter((section) => section !== 'spells' || casts);
}

/** The pair the bar shows. A stored Spells that cannot be cast gives its place
 *  to another section; the stored pair is left as it was. */
export function shortcutsFor(sheet: SheetData): SheetShortcuts {
  const offered = sheetSections(sheet);
  const stored = sheet.character.rules.shortcuts;
  if (stored === undefined) {
    if (offered.includes('spells')) return ['actions', 'spells'];
    return ['actions', 'abilities'];
  }
  const [first, second] = stored;
  const kept = (section: SheetSection, other: SheetSection): SheetSection => {
    if (offered.includes(section)) return section;
    if (other === 'abilities') return 'features';
    return 'abilities';
  };
  return [kept(first, second), kept(second, first)];
}

/** Null goes back to the default pair. */
export function setShortcuts(sheet: SheetData, shortcuts: SheetShortcuts | null): SheetData {
  const rules = { ...sheet.character.rules };
  if (shortcuts === null) {
    delete rules.shortcuts;
  } else {
    rules.shortcuts = shortcuts;
  }
  return { ...sheet, character: { ...sheet.character, rules } };
}

/** The pick after a tap: two sections in bar order. A tap on a finished pair
 *  starts over, and a tap on the only one picked takes it back. */
export function pickShortcut(
  picked: readonly SheetSection[],
  section: SheetSection,
): SheetSection[] {
  if (picked.length !== 1) return [section];
  if (picked[0] === section) return [];
  return [picked[0], section];
}

const NEXT: Record<PageIndex, PageIndex> = { 0: 1, 1: 2, 2: 0 };
const PREVIOUS: Record<PageIndex, PageIndex> = { 0: 2, 1: 0, 2: 1 };

export function turnPage(page: PageIndex, step: -1 | 1): PageIndex {
  if (step === 1) return NEXT[page];
  return PREVIOUS[page];
}

/** Where a page sits beside the current one: -1 left, 0 shown, 1 right. */
export function pageOffset(page: PageIndex, current: PageIndex): -1 | 0 | 1 {
  if (page === current) return 0;
  if (page === NEXT[current]) return 1;
  return -1;
}

/** `third` is null while the third page shows the tiles. */
export function openSection(
  shortcuts: SheetShortcuts,
  section: SheetSection,
  third: SheetSection | null,
): { page: PageIndex; third: SheetSection | null } {
  if (section === shortcuts[0]) return { page: 0, third };
  if (section === shortcuts[1]) return { page: 1, third };
  return { page: 2, third: section };
}

/** The page a view sits on, or null when it is on none. `section` null is the
 *  tiles. A third section that has since become a shortcut gives the tiles
 *  their page back. */
export function sectionPage(
  shortcuts: SheetShortcuts,
  section: SheetSection | null,
  third: SheetSection | null,
): PageIndex | null {
  if (section === shortcuts[0]) return 0;
  if (section === shortcuts[1]) return 1;
  let shown = third;
  if (shown !== null && shortcuts.includes(shown)) shown = null;
  if (section === shown) return 2;
  return null;
}
