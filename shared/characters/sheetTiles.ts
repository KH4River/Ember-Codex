import type { SheetData } from '../models/Sheet';
import type { SheetSection } from '../models/SheetSection';
import type { Translate } from '../packs/diagnostics';
import { deriveSheet } from './derive';
import { actionList } from './sheetActions';
import { featureSections } from './sheetFeatureSections';
import { experienceText } from './sheetProfile';
import { pips, type Pip } from './sheetResources';
import { sheetSections } from './sheetSections';
import { coinText } from './sheetText';
import { passiveRows, slotRows, spellGroupLabel, type SlotRow } from './sheetViews';

/** A count of uses on a tile. It is shown, never pressed. */
export interface TilePool {
  label: string;
  pips: Pip[];
}

/** What the Sections page says about one section. */
export interface SectionTile {
  section: SheetSection;
  lines: string[];
  pools: TilePool[];
}

type TileContent = Omit<SectionTile, 'section'>;

function actionsTile(sheet: SheetData, t: Translate): TileContent {
  const count = actionList(sheet, t).reduce((sum, section) => sum + section.rows.length, 0);
  return { lines: [t({ key: 'mobile.tile.actions', values: { count } })], pools: [] };
}

function slotLabel(slot: SlotRow, t: Translate): string {
  if (slot.pool === 'pact') return t({ key: 'mobile.pactSlots' });
  return spellGroupLabel(slot.level, t);
}

function spellsTile(sheet: SheetData, t: Translate): TileContent {
  const pools = slotRows(sheet)
    .filter((slot) => slot.max > 0)
    .map((slot) => ({ label: slotLabel(slot, t), pips: pips(slot.max, slot.spent) }));
  return { lines: [], pools };
}

function abilitiesTile(sheet: SheetData, t: Translate): TileContent {
  const passive = passiveRows(deriveSheet(sheet), t).find((row) => row.spotlight);
  if (passive === undefined) return { lines: [], pools: [] };
  const values = { name: passive.name, value: passive.value };
  return { lines: [t({ key: 'mobile.tile.passive', values })], pools: [] };
}

function featuresTile(sheet: SheetData, t: Translate): TileContent {
  const [first] = featureSections(sheet, t).sections.flatMap((section) =>
    section.entries.flatMap((entry) => entry.pools),
  );
  if (first === undefined) return { lines: [], pools: [] };
  return { lines: [], pools: [{ label: first.name, pips: first.pips }] };
}

function inventoryTile(sheet: SheetData, t: Translate): TileContent {
  const count = sheet.character.items.length;
  const lines = [
    coinText(sheet.character.goldCp, t),
    t({ key: 'mobile.tile.items', values: { count } }),
  ];
  return { lines, pools: [] };
}

function characterTile(sheet: SheetData, t: Translate): TileContent {
  const xp = sheet.character.experiencePoints;
  if (xp === null || xp === undefined) return { lines: [], pools: [] };
  return { lines: [experienceText(sheet, t)], pools: [] };
}

const TILES: Record<SheetSection, (sheet: SheetData, t: Translate) => TileContent> = {
  actions: actionsTile,
  spells: spellsTile,
  abilities: abilitiesTile,
  features: featuresTile,
  inventory: inventoryTile,
  character: characterTile,
};

export function sectionTiles(sheet: SheetData, t: Translate): SectionTile[] {
  return sheetSections(sheet).map((section) => ({ section, ...TILES[section](sheet, t) }));
}
