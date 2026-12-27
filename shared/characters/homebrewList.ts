import type { MessageKey } from '../i18n/en';
import type { ItemType } from '../models/Authoring';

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
function itemType(item: Typed) {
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
