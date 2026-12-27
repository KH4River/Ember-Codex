import type { CharacterItem } from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { CreatedItem } from '../models/CustomItem';
import type { SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { customItemContent } from './customItems';
import { coinText, optionalNumber } from './sheetText';
import { carriedWeight, inventoryRows, type InventoryRow } from './sheetViews';

export interface ItemBadge {
  kind: 'magic' | 'healing' | 'equipped' | 'attuned' | 'pact';
  label: string;
}

/** An inventory row with its words. */
export interface InventoryEntry extends InventoryRow {
  badges: ItemBadge[];
  /** The weight of all of them together. */
  weightText: string;
  costText: string | null;
  equipLabel: string;
  /** Null when the item needs no attunement. */
  attuneLabel: string | null;
  /** Null when the character cannot bind it as a pact weapon. */
  pactLabel: string | null;
}

export function toggleEquipped(sheet: SheetData, ref: Ref): SheetData {
  return changeCarried(sheet, ref, (carried) => ({ ...carried, equipped: !carried.equipped }));
}

export function toggleAttuned(sheet: SheetData, ref: Ref): SheetData {
  return changeCarried(sheet, ref, (carried) => ({ ...carried, attuned: !carried.attuned }));
}

/** Binds the pact weapon, or lets it go. Binding one ends the bond with any
 *  other. */
export function togglePact(sheet: SheetData, ref: Ref): SheetData {
  const items = sheet.character.items.map(({ pact, ...carried }): CharacterItem => {
    if (carried.item !== ref || pact === true) return carried;
    return { ...carried, pact: true };
  });
  return { ...sheet, character: { ...sheet.character, items } };
}

/** The sheet itself when the item is not carried. */
export function removeItem(sheet: SheetData, ref: Ref): SheetData {
  const items = sheet.character.items.filter((carried) => carried.item !== ref);
  if (items.length === sheet.character.items.length) return sheet;
  return { ...sheet, character: { ...sheet.character, items } };
}

/** The sheet itself when the text is not a count of at least 1. */
export function setQuantity(sheet: SheetData, ref: Ref, value: string): SheetData {
  const quantity = optionalNumber(value);
  if (quantity === null || quantity < 1) return sheet;
  return changeCarried(sheet, ref, (carried) => ({ ...carried, quantity }));
}

/** Equipping is sheet state: the same rows feed the AC derivation and the
 *  ammunition count. */
function changeCarried(
  sheet: SheetData,
  ref: Ref,
  change: (carried: CharacterItem) => CharacterItem
): SheetData {
  const items = sheet.character.items.map((carried) => {
    if (carried.item !== ref) return carried;
    return change(carried);
  });
  return { ...sheet, character: { ...sheet.character, items } };
}

/** Adds the item the player typed and carries one of it. The content row is
 *  made by the same mapping the read path uses, so the row renders now and a
 *  reload produces the same thing. The sheet itself when already carried. */
export function addCreatedItem(sheet: SheetData, created: CreatedItem): SheetData {
  if (sheet.character.items.some((entry) => entry.item === created.ref)) return sheet;
  const carried = { item: created.ref, quantity: 1, equipped: false, attuned: false };
  return {
    ...sheet,
    items: [...sheet.items, customItemContent(created.ref, created.entry)],
    character: { ...sheet.character, items: [...sheet.character.items, carried] },
  };
}

export function inventoryEntries(sheet: SheetData, t: Translate): InventoryEntry[] {
  return inventoryRows(sheet).map((row) => entryOf(row, t));
}

function entryOf(row: InventoryRow, t: Translate): InventoryEntry {
  let costText: string | null = null;
  if (row.costCp > 0) costText = coinText(row.costCp, t);
  let equipLabel = t({ key: 'sheet.equip' });
  if (row.equipped) equipLabel = t({ key: 'sheet.unequip' });
  return {
    ...row,
    badges: badgesOf(row, t),
    weightText: t({ key: 'sheet.pounds', values: { value: carriedWeight([row]) } }),
    costText,
    equipLabel,
    attuneLabel: attuneLabel(row, t),
    pactLabel: pactLabel(row, t),
  };
}

function badgesOf(row: InventoryRow, t: Translate): ItemBadge[] {
  const badges: ItemBadge[] = [];
  if (row.isMagicalItem) badges.push({ kind: 'magic', label: t({ key: 'sheet.magic' }) });
  if (row.healing) badges.push({ kind: 'healing', label: t({ key: 'sheet.healing' }) });
  if (row.equipped) badges.push({ kind: 'equipped', label: t({ key: 'sheet.equipped' }) });
  if (row.attuned) badges.push({ kind: 'attuned', label: t({ key: 'sheet.attuned' }) });
  if (row.pact && row.pactable) badges.push({ kind: 'pact', label: t({ key: 'sheet.pactWeapon' }) });
  return badges;
}

function pactLabel(row: InventoryRow, t: Translate): string | null {
  if (!row.pactable) return null;
  if (row.pact) return t({ key: 'sheet.unbindPact' });
  return t({ key: 'sheet.bindPact' });
}

function attuneLabel(row: InventoryRow, t: Translate): string | null {
  if (!row.requiresAttunement) return null;
  if (row.attuned) return t({ key: 'sheet.unattune' });
  return t({ key: 'sheet.attune' });
}
