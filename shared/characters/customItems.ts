import type { CustomItemInput } from '../models/CustomItem';
import type { ActionRange, SheetItemContent } from '../models/Sheet';

/** The row a freshly written item reads back as. A host that shows it before
 *  the next sheet load uses this instead of inventing a second mapping; the
 *  read path produces the same shape from the same row. */
export function customItemContent(ref: string, input: CustomItemInput): SheetItemContent {
  return {
    ref,
    name: input.name.trim(),
    weight: input.weight,
    costCp: input.costCp,
    requiresAttunement: input.requiresAttunement,
    isMagicalItem: input.isMagicalItem === true,
    hasEffects: (input.effects?.length ?? 0) > 0,
    description: input.description?.trim() || null,
    armour:
      input.armour === undefined
        ? null
        : {
            type: input.armour.armourType,
            baseAc: input.armour.baseAc,
            maxDexBonus: input.armour.maxDexBonus ?? null,
            stealthDisadvantage: input.armour.stealthDisadvantage,
          },
    weapon:
      input.weapon === undefined
        ? null
        : {
            category: input.weapon.category,
            damageDice: input.weapon.damageDice,
            damageType: input.weapon.damageType ?? '',
            versatileDice: input.weapon.versatileDice ?? null,
            masteryProperty: input.weapon.masteryProperty ?? null,
            properties: input.weapon.properties ?? [],
            attackBonus: input.weapon.attackBonus ?? 0,
            damageBonus: input.weapon.damageBonus ?? 0,
            ammunition: input.weapon.ammunition ?? null,
            thrownRange: rangeOf(input.weapon.thrownRange),
            range: rangeOf(input.weapon.range),
          },
  };
}

function rangeOf(range: number | { normal: number; long?: number } | undefined): ActionRange | null {
  if (range === undefined) return null;
  if (typeof range === 'number') return { normal: range, long: null };
  return { normal: range.normal, long: range.long ?? null };
}
