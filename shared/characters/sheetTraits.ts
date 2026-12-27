import type { AbilityCode, EffectTraitKind, PackEffectTrait } from '../models/ContentPack';
import type { ActionDetail, SheetEffect } from '../models/Sheet';
import type { D20Rules } from './combat';

/** The trait of one kind the live effects give; the highest amount wins. */
export function traitOf(
  effects: readonly SheetEffect[],
  kind: EffectTraitKind,
): PackEffectTrait | null {
  let best: PackEffectTrait | null = null;
  for (const effect of effects) {
    for (const trait of effect.traits ?? []) {
      if (trait.kind !== kind) continue;
      if (best === null || (trait.amount ?? 0) > (best.amount ?? 0)) best = trait;
    }
  }
  return best;
}

export function hasTrait(effects: readonly SheetEffect[], kind: EffectTraitKind): boolean {
  return traitOf(effects, kind) !== null;
}

/** A roll of a d20 the traits may change. */
export interface D20Test {
  kind: 'attack' | 'check' | 'save' | 'initiative';
  ability: AbilityCode | null;
  /** The check uses a skill or tool the character is proficient with. */
  proficient: boolean;
}

export function d20Rules(effects: readonly SheetEffect[], test: D20Test): D20Rules {
  const rules: D20Rules = { rerollOne: hasTrait(effects, 'reroll_ones') };
  if (test.kind !== 'check' || !test.proficient) return rules;
  return { ...rules, least: traitOf(effects, 'proficient_check_minimum')?.amount };
}

/** The total a check or save counts as: never under the score a trait names. */
export function flooredTotal(
  effects: readonly SheetEffect[],
  test: D20Test,
  total: number,
  score: (ability: AbilityCode) => number,
): number {
  if (test.kind !== 'check' && test.kind !== 'save') return total;
  const floor = traitOf(effects, 'score_floor');
  if (floor?.ability === undefined || floor.ability !== test.ability) return total;
  return Math.max(total, score(floor.ability));
}

/** The level of the slot an action spends, or null when it spends none. */
export function slotSpent(action: ActionDetail): number | null {
  return action.costs.find((cost) => cost.kind === 'spell_slot')?.level ?? null;
}

/** What a trait adds per slot level to healing cast with a slot. */
export function slotHealing(
  effects: readonly SheetEffect[],
  kind: 'heal_slot_bonus' | 'heal_caster_bonus',
  action: ActionDetail,
): number {
  const level = slotSpent(action);
  const trait = traitOf(effects, kind);
  if (action.source !== 'spell' || level === null || trait === null) return 0;
  return (trait.amount ?? 0) + level;
}

/** Healing dice that are not rolled: a spell's, or those of the pool named. */
export function healsMaximum(effects: readonly SheetEffect[], action: ActionDetail): boolean {
  const trait = traitOf(effects, 'heal_maximum');
  if (trait === null) return false;
  if (action.source === 'spell') return true;
  return (
    trait.resource !== undefined &&
    action.costs.some((cost) => cost.resource === trait.resource)
  );
}
