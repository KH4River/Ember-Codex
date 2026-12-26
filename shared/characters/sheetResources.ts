import type { Ref } from '../models/ContentPack';
import type {
  ActionStep,
  PackResourceTerm,
  SheetData,
  SheetResource,
  SheetSlotRestore,
} from '../models/Sheet';
import {
  abilityModifier,
  recoveryTotal,
  resourceMax as termsMax,
  resourceTotal,
  rollDice,
  type RandomSource,
  type ResourceContext,
} from './combat';
import { effectiveAbilityScore, liveEffects, proficiencyBonusFor } from './derive';

type SlotPool = 'spellcasting' | 'pact';

/** One use of a pool or one slot, and what a press on it does. */
export interface Pip {
  used: boolean;
  change: 1 | -1;
}

/** The spent pips come first, so a full one spends and a used one gives back. */
export function pips(max: number, spent: number): Pip[] {
  return Array.from({ length: Math.max(0, max) }, (_, index): Pip => {
    if (index < spent) return { used: true, change: -1 };
    return { used: false, change: 1 };
  });
}

/** What is left of a maximum, as both apps print it: 2/3. */
export function usesText(max: number, spent: number): string {
  return `${max - spent}/${max}`;
}

/** The number a resource's pips are measured against, or null when the player
 *  must type it. */
export function resourceMax(sheet: SheetData, resource: SheetResource): number | null {
  if (resource.maxOverride !== null) return resource.maxOverride;
  const character = sheet.character;
  const effects = liveEffects(sheet);
  const characterLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  return resourceTotal(resource, {
    characterLevel,
    classLevel: (classRef) =>
      character.classes.find((entry) => entry.class === classRef)?.level ?? 0,
    abilityModifier: (ability) =>
      abilityModifier(effectiveAbilityScore(character, ability, effects)),
    proficiencyBonus: 2 + Math.floor((characterLevel - 1) / 4),
  });
}

/** The numbers a recovery term needs, from the same sheet the pools use. */
export function resourceContext(sheet: SheetData): ResourceContext {
  const character = sheet.character;
  const levels = new Map(character.classes.map((entry) => [entry.class, entry.level]));
  const characterLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  return {
    classLevel: (ref) => levels.get(ref) ?? 0,
    characterLevel,
    abilityModifier: (ability) =>
      abilityModifier(effectiveAbilityScore(character, ability, liveEffects(sheet))),
    proficiencyBonus: proficiencyBonusFor(characterLevel),
  };
}

/** Marks pips spent, or unspent for a negative amount. It may pass the
 *  maximum: the player can overspend a pool and the pips show it. */
export function spend(sheet: SheetData, ref: Ref, amount: number): SheetData {
  return {
    ...sheet,
    resources: sheet.resources.map((entry) =>
      entry.ref === ref
        ? { ...entry, spent: Math.max(0, entry.spent + amount) }
        : entry,
    ),
  };
}

export function regain(sheet: SheetData, ref: Ref, amount: number): SheetData {
  return spend(sheet, ref, -amount);
}

export function setResourceMax(sheet: SheetData, ref: Ref, max: number | null): SheetData {
  return {
    ...sheet,
    resources: sheet.resources.map((entry) =>
      entry.ref === ref ? { ...entry, maxOverride: max } : entry,
    ),
  };
}

/** What an action's cost or step does to a pool: spending stops at the
 *  maximum, and regaining stops at zero. */
export function adjustResource(sheet: SheetData, ref: Ref, amount: number): SheetData {
  return {
    ...sheet,
    resources: sheet.resources.map((resource) => {
      if (resource.ref !== ref) return resource;
      const next = resource.spent + amount;
      if (amount <= 0) {
        return { ...resource, spent: Math.max(0, next) };
      }
      const max = resourceMax(sheet, resource);
      return {
        ...resource,
        spent: max === null ? next : Math.min(max, Math.max(0, next)),
      };
    }),
  };
}

export function spendUse(sheet: SheetData, effect: Ref, amount: number): SheetData {
  return {
    ...sheet,
    uses: sheet.uses.map((entry) =>
      entry.effect === effect
        ? { ...entry, usesSpent: Math.max(0, entry.usesSpent + amount) }
        : entry,
    ),
  };
}

/** Spends slots of one level, or gives them back for a negative amount. A
 *  level with no row yet gets one. */
export function spendSlot(
  sheet: SheetData,
  pool: SlotPool,
  level: number,
  amount: number,
): SheetData {
  const existing = sheet.spellSlots.find(
    (entry) => entry.pool === pool && entry.slotLevel === level,
  );
  if (existing === undefined) {
    const created = {
      pool,
      slotLevel: level,
      spent: Math.max(0, amount),
      shortRestGeneration: 0,
      longRestGeneration: 0,
    };
    return { ...sheet, spellSlots: [...sheet.spellSlots, created] };
  }
  return {
    ...sheet,
    spellSlots: sheet.spellSlots.map((entry) =>
      entry.pool === pool && entry.slotLevel === level
        ? { ...entry, spent: Math.max(0, entry.spent + amount) }
        : entry,
    ),
  };
}

/** A fired attack spends one piece of ammunition; the row stays at zero so
 *  the player can buy more against the same item. */
export function spendAmmunition(sheet: SheetData, ref: Ref): SheetData {
  return {
    ...sheet,
    character: {
      ...sheet.character,
      items: sheet.character.items.map((item) =>
        item.item === ref
          ? { ...item, quantity: Math.max(0, item.quantity - 1) }
          : item,
      ),
    },
  };
}

/** What a rest leaves of a pool's spent pips. */
export function recovered(
  resource: SheetResource,
  event: 'short_rest' | 'long_rest' | 'initiative',
  context: ResourceContext,
): number {
  const recovery = resource.recovery.find(
    (entry) => entry.event === event && (entry.fromLevel ?? 1) <= resource.level,
  );
  if (recovery === undefined) return resource.spent;
  const amount = recoveryTotal(recovery, context);
  if (amount === null) return 0;
  return Math.max(0, resource.spent - amount);
}

/** Rolling Initiative gives back what the pools say, up to the uses they name. */
export function recoverOnInitiative(sheet: SheetData): SheetData {
  const context = resourceContext(sheet);
  return {
    ...sheet,
    resources: sheet.resources.map((resource) => {
      const spent = recovered(resource, 'initiative', context);
      const recovery = resource.recovery.find((entry) => entry.event === 'initiative');
      if (recovery?.upTo === undefined) return { ...resource, spent };
      const kept = Math.max(0, (resourceMax(sheet, resource) ?? 0) - recovery.upTo);
      return { ...resource, spent: Math.min(resource.spent, Math.max(spent, kept)) };
    }),
  };
}

export interface LongRestResult {
  spent: number;
  restsLeft: number | null;
  /** The roll that set the wait, when this rest made one. */
  rolled: number | null;
}

/** What a long rest leaves of a pool whose use waits for a number of rests.
 *  The first long rest after the use rolls the wait and counts as one of the
 *  rests; the use returns when none are left. */
export function afterLongRest(
  resource: SheetResource,
  restDice: string,
  random: RandomSource,
): LongRestResult {
  if (resource.spent === 0) return { spent: 0, restsLeft: null, rolled: null };
  let rolled: number | null = null;
  let waiting = resource.restsLeft ?? null;
  if (waiting === null) {
    rolled = rollDice(restDice, random)?.total ?? 1;
    waiting = rolled;
  }
  const left = waiting - 1;
  if (left <= 0) return { spent: 0, restsLeft: null, rolled };
  return { spent: resource.spent, restsLeft: left, rolled };
}

/** A step's amount: a constant or a term such as half a class level. */
export function stepAmount(step: ActionStep, context: ResourceContext): number {
  if (step.amountKind === null || step.amountKind === undefined) return step.amount ?? 0;
  const terms: PackResourceTerm[] = [
    {
      kind: step.amountKind,
      amount: step.amount ?? undefined,
      ability: step.amountAbility ?? undefined,
      class: step.amountClass ?? undefined,
    },
  ];
  return termsMax(terms, context) ?? 0;
}

/** The combined slot levels a restore can spend. */
export function slotBudget(
  restore: SheetSlotRestore,
  maxima: readonly { level: number; max: number }[],
  context: ResourceContext,
): number {
  const total = maxima.reduce((sum, entry) => sum + entry.level * entry.max, 0);
  if (restore.budgetKind === 'all') return total;
  if (restore.budgetKind === 'half_max') {
    return restore.rounding === 'up' ? Math.ceil(total / 2) : Math.floor(total / 2);
  }
  const level = restore.classRef === null ? 0 : context.classLevel(restore.classRef);
  return restore.rounding === 'up' ? Math.ceil(level / 2) : Math.floor(level / 2);
}

export interface TrackerRow {
  ref: Ref;
  name: string;
  /** Null until the player types it. */
  max: number | null;
  /** The player may set the maximum: the content gives none, or says so. */
  typed: boolean;
  spent: number;
  pips: Pip[];
  text: string;
  /** The long rests a spent use still waits for; null when none is rolled. */
  restsLeft: number | null;
}

/** Every pool of limited uses the character has, as both apps draw it. */
export function trackerRows(sheet: SheetData): TrackerRow[] {
  return sheet.resources.map((resource) => {
    const max = resourceMax(sheet, resource);
    const row = {
      ref: resource.ref,
      name: resource.name,
      max,
      typed: resource.manual || max === null,
      spent: resource.spent,
      restsLeft: resource.restsLeft ?? null,
    };
    if (max === null) return { ...row, pips: [], text: '' };
    return { ...row, pips: pips(max, resource.spent), text: usesText(max, resource.spent) };
  });
}
