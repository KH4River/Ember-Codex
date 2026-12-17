import type { DatabaseApi } from '../api/DatabaseApi';
import type { MessageKey } from '../i18n/en';
import type { PackFile, PackItem } from '../models/ContentPack';
import { CUSTOM_SOURCE_SLUG } from '../models/CustomItem';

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

const TYPES: { type: ItemType; label: MessageKey; holds: (item: PackItem) => boolean }[] = [
  { type: 'weapon', label: 'homebrew.type.weapon', holds: (item) => item.weapon !== undefined },
  { type: 'armour', label: 'homebrew.type.armour', holds: (item) => item.armour !== undefined },
  { type: 'ammunition', label: 'homebrew.type.ammunition', holds: (item) => item.ammunition === true },
  { type: 'other', label: 'homebrew.type.other', holds: () => true },
];

/** The type an item is listed under: the first that fits. */
export function itemType(item: PackItem) {
  return TYPES.find((entry) => entry.holds(item))!;
}

/** Every type in a fixed order, empty ones included, names matching `query`. */
export function itemGroups(items: readonly PackItem[], query: string) {
  const wanted = query.trim().toLowerCase();
  const shown = items
    .filter((item) => item.name.toLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
  return TYPES.map(({ type, label }) => ({
    type,
    label,
    items: shown.filter((item) => itemType(item).type === type),
  }));
}
