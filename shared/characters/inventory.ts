import type { Ref } from '../models/ContentPack';
import type { ActionDetail, SheetItemContent } from '../models/Sheet';

/** The one rule the inventory sorts on: what the player reaches for first.
 *  A healing draught outranks a sword because it is used when the fight has
 *  already gone wrong; anything that changes a stat or an action outranks the
 *  rope and the rations. */
export interface OrderableItem {
  ref: Ref;
  name: string;
  costCp: number;
  isMagicalItem: boolean;
  /** A heal step on one of the item's actions. */
  healing: boolean;
  /** A weapon, armour, an effect or an action of its own. */
  affects: boolean;
}

/** Healing, then changing, then the rest; magic outranks mundane inside each
 *  band, and the dearest first, because the better item is the one worth
 *  finding. */
export function orderInventory<T extends OrderableItem>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      band(a) - band(b) ||
      Number(b.isMagicalItem) - Number(a.isMagicalItem) ||
      b.costCp - a.costCp ||
      a.name.localeCompare(b.name),
  );
}

function band(item: OrderableItem): number {
  if (item.healing) return 0;
  if (item.affects) return 1;
  return 2;
}

/** The carried items that heal, found on their own actions so no column has to
 *  repeat what the pack already says. */
export function healingItemRefs(actions: readonly ActionDetail[]): Set<Ref> {
  const refs = new Set<Ref>();
  for (const action of actions) {
    if (action.ownerKind !== 'item') continue;
    if (!action.steps.some((step) => step.kind === 'heal')) continue;
    refs.add(action.owner);
  }
  return refs;
}

/** A weapon or armour changes an attack; an effect or an action of its own
 *  changes what the character can do. Nothing else earns a higher band. */
export function itemAffects(
  item: SheetItemContent,
  actions: readonly ActionDetail[],
): boolean {
  if (item.weapon !== null || item.armour !== null || item.hasEffects) return true;
  return actions.some(
    (action) => action.ownerKind === 'item' && action.owner === item.ref,
  );
}
