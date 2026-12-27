import type { DatabaseApi } from '../api/DatabaseApi';
import type { MessageKey } from '../i18n/en';
import type { PackFile, PackItem } from '../models/ContentPack';
import { CUSTOM_SOURCE_SLUG, type CustomItemInput } from '../models/CustomItem';
import type { Translate } from '../packs/diagnostics';
import { codeLabel, damageTypeLabel } from './itemDraft';
import { join } from './sheetText';

type PackApi = Pick<DatabaseApi, 'listPacks' | 'exportPack'>;

/** Every item the player has written. The pack can be removed, and is not
 *  there to export until the next item recreates it. */
export async function customItems(api: PackApi): Promise<PackItem[]> {
  const packs = await api.listPacks();
  if (!packs.some(({ slug }) => slug === CUSTOM_SOURCE_SLUG)) return [];
  const file = JSON.parse(await api.exportPack(CUSTOM_SOURCE_SLUG)) as PackFile;
  return file.items ?? [];
}

export type ItemType = 'weapon' | 'armour' | 'ammunition' | 'other';

/** What tells the types apart, in an authored item or an installed one. */
interface Typed {
  weapon?: object | null;
  armour?: object | null;
  ammunition?: boolean;
}

export const ITEM_TYPES: { type: ItemType; label: MessageKey; holds: (item: Typed) => boolean }[] = [
  { type: 'weapon', label: 'homebrew.type.weapon', holds: (item) => Boolean(item.weapon) },
  { type: 'armour', label: 'homebrew.type.armour', holds: (item) => Boolean(item.armour) },
  { type: 'ammunition', label: 'homebrew.type.ammunition', holds: (item) => item.ammunition === true },
  { type: 'other', label: 'homebrew.type.other', holds: () => true },
];

/** The type an item is listed under: the first that fits. */
export function itemType(item: Typed) {
  return ITEM_TYPES.find((entry) => entry.holds(item))!;
}

/** Every type in a fixed order, empty ones included, each with its items. */
export function groupByType<Item extends Typed>(items: readonly Item[]) {
  return ITEM_TYPES.map(({ type, label }) => ({
    type,
    label,
    items: items.filter((item) => itemType(item).type === type),
  }));
}

/** Every type in a fixed order, empty ones included, names matching `query`. */
export function itemGroups(items: readonly PackItem[], query: string) {
  const wanted = query.trim().toLowerCase();
  const shown = items
    .filter((item) => item.name.toLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
  return groupByType(shown);
}

/** What an item, saved or still being written, is shown as. */
export function itemPreview(item: CustomItemInput, t: Translate) {
  return {
    name: item.name,
    kind: kindLine(item, t),
    rows: [
      { label: t({ key: 'homebrew.itemForm.weight' }), value: String(item.weight) },
      { label: t({ key: 'homebrew.itemForm.cost' }), value: String(item.costCp) },
    ],
    text: item.description ?? '',
  };
}

/** Its type, and whether it is magical. An unnamed draft has neither yet. */
function kindLine(item: CustomItemInput, t: Translate): string | null {
  if (item.name === '') return null;
  const kind = t({ key: itemType(item).label });
  if (!item.isMagicalItem) return kind;
  return `${kind} · ${t({ key: 'homebrew.itemForm.magical' })}`;
}

/** The one line that tells a weapon or armour apart. */
export function itemSummary(item: CustomItemInput, t: Translate): string {
  let attunement: string | null = null;
  if (item.requiresAttunement) attunement = t({ key: 'homebrew.itemForm.attunement' });
  return join(...weaponParts(item, t), ...armourParts(item, t), attunement);
}

function weaponParts({ weapon }: CustomItemInput, t: Translate): string[] {
  if (weapon === undefined) return [];
  let type = '';
  if (weapon.damageType) type = damageTypeLabel(weapon.damageType, t);
  return [
    codeLabel(weapon.category),
    `${weapon.damageDice} ${type}`.trim(),
    (weapon.properties ?? []).map(codeLabel).join(', '),
  ];
}

function armourParts({ armour }: CustomItemInput, t: Translate): string[] {
  if (armour === undefined) return [];
  const base = `${t({ key: 'homebrew.itemForm.baseAc' })} ${armour.baseAc}`;
  return [codeLabel(armour.armourType), base];
}
