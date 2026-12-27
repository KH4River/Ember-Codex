import type {
  ActionDetail,
  CharacterActionUse,
  RestTrigger,
  SheetData,
  SheetResource,
  SheetSlotRestore,
} from '../models/Sheet';
import type { CharacterRollLogEntry } from '../models/Character';
import type { Translate } from '../packs/diagnostics';
import { resetDeathSaves, type RandomSource } from './combat';
import { randomFace, type RollDie } from './sheetDice';
import { appendLogs, logMessage } from './sheetLog';
import { endTurn, withoutConcentration } from './sheetCombat';
import type { SheetStore } from './sheetStore';
import { withDeathSaves } from './sheetHp';
import { liveEffects } from './derive';
import { hasTrait } from './sheetTraits';
import { loweredExhaustion, EXHAUSTION } from './sheetExhaustion';
import { HIT_DIE_SIDES, spendTotal, withSpent, type HitDiceSpend } from './sheetHitDice';
import {
  adjustResource,
  afterLongRest,
  recovered,
  resourceContext,
  slotBudget,
  stepAmount,
} from './sheetResources';

/** The limited riders the player has used: once per turn, and once per rest.
 *  They are not saved with the character. */
export interface Spent {
  turn: ReadonlySet<number>;
  rest: ReadonlySet<number>;
}

/** What is still spent after a boundary: the turn's riders end with the turn,
 *  and both kinds end with any rest. */
export function spentAfter(event: 'endTurn' | 'shortRest' | 'longRest', spent: Spent): Spent {
  if (event === 'endTurn') return { turn: new Set(), rest: spent.rest };
  return { turn: new Set(), rest: new Set() };
}

/** Ending the turn: the riders used once a turn come back, and both expiry
 *  kinds tick. */
export function finishTurn(
  store: Pick<SheetStore, 'state' | 'update' | 'spend'>,
  t: Translate,
  now: () => number
): void {
  store.spend(spentAfter('endTurn', store.state().spent));
  store.update((sheet) => endTurn(sheet, t, now));
}

/** A short rest recovers what its resources, uses and pact slots say. */
export function shortRest(sheet: SheetData): SheetData {
  const context = resourceContext(sheet);
  return {
    ...sheet,
    character: {
      ...sheet.character,
      rests: { ...sheet.character.rests, short: sheet.character.rests.short + 1 },
    },
    resources: sheet.resources.map((resource) => ({
      ...resource,
      spent: recovered(resource, 'short_rest', context),
      shortRestGeneration: resource.shortRestGeneration + 1,
    })),
    uses: sheet.uses.map((use) => ({
      ...use,
      shortRestGeneration: use.shortRestGeneration + 1,
    })),
    spellSlots: sheet.spellSlots.map((slot) => {
      if (slot.pool !== 'pact') return slot;
      return { ...slot, spent: 0, shortRestGeneration: slot.shortRestGeneration + 1 };
    }),
  };
}

/** A long rest restores hit points and every spent hit point die, lowers
 *  exhaustion by a level, restores every use and slot, and ends what lasts
 *  until a rest, concentration included. */
export function longRest(
  sheet: SheetData,
  t: Translate,
  now: () => number,
  random: RandomSource,
): SheetData {
  const context = resourceContext(sheet);
  const waits: CharacterRollLogEntry[] = [];
  const resources = sheet.resources.map((resource) => {
    const restDice = longRestDice(resource);
    if (restDice === null) {
      return {
        ...resource,
        spent: recovered(resource, 'long_rest', context),
        restsLeft: null,
        longRestGeneration: resource.longRestGeneration + 1,
      };
    }
    const result = afterLongRest(resource, restDice, random);
    if (result.rolled !== null) {
      const values = { name: resource.name, dice: restDice, roll: result.rolled };
      waits.push(logMessage({ key: 'sheet.log.restWait', values }, 'other', t, now));
    }
    return {
      ...resource,
      spent: result.spent,
      restsLeft: result.restsLeft,
      longRestGeneration: resource.longRestGeneration + 1,
    };
  });
  const inspired = hasTrait(liveEffects(sheet), 'long_rest_inspiration');
  return {
    ...sheet,
    character: {
      ...sheet.character,
      inspiration: sheet.character.inspiration || inspired,
      rests: { ...sheet.character.rests, long: sheet.character.rests.long + 1 },
      hp: { ...sheet.character.hp, current: sheet.character.hp.max, temp: 0, hitDiceSpent: {} },
    },
    conditions: lowerExhaustion(sheet),
    resources,
    uses: sheet.uses.map((use) => ({
      ...use,
      usesSpent: 0,
      longRestGeneration: use.longRestGeneration + 1,
    })),
    spellSlots: sheet.spellSlots.map((slot) => ({
      ...slot,
      spent: 0,
      longRestGeneration: slot.longRestGeneration + 1,
    })),
    concentration: null,
    combat: withDeathSaves(sheet.combat, resetDeathSaves()),
    activeEffects: withoutConcentration(
      sheet.activeEffects.filter(
        (effect) => effect.durationKind !== 'until_rest' && effect.durationKind !== 'rounds',
      ),
      sheet.concentration,
    ),
    rollLog: appendLogs(
      sheet.rollLog,
      [logMessage({ key: 'sheet.log.longRest' }, 'other', t, now), ...waits],
      now,
    ),
  };
}

/** The dice a pool's long-rest recovery waits on, when it has them and the
 *  owner has reached the level that recovery starts at. */
function longRestDice(resource: SheetResource): string | null {
  const recovery = resource.recovery.find(
    (entry) => entry.event === 'long_rest' && (entry.fromLevel ?? 1) <= resource.level,
  );
  return recovery?.restDice ?? null;
}

/** Finishing a long rest removes one level of exhaustion. */
function lowerExhaustion(sheet: SheetData): SheetData['conditions'] {
  if (!sheet.conditions.some((entry) => entry.condition === EXHAUSTION)) return sheet.conditions;
  return loweredExhaustion(sheet.conditions);
}

/** The hit dice a short rest spends, each healing its roll plus the modifier
 *  with a minimum of 1 hit point. */
export function rollHitDice(
  count: number,
  sides: number,
  constitution: number,
  random: RandomSource,
): { dice: RollDie[]; healed: number } {
  const dice: RollDie[] = [];
  let healed = 0;
  for (let index = 0; index < count; index += 1) {
    const value = randomFace(sides, random);
    dice.push({ sides, value });
    healed += Math.max(1, value + constitution);
  }
  return { dice, healed };
}

/** Rolls the dice of every size asked for, in one set. */
export function rollHitDicePool(
  spend: HitDiceSpend,
  constitution: number,
  random: RandomSource,
): { dice: RollDie[]; healed: number } {
  const dice: RollDie[] = [];
  let healed = 0;
  for (const sides of HIT_DIE_SIDES) {
    const rolled = rollHitDice(spend[sides] ?? 0, sides, constitution, random);
    dice.push(...rolled.dice);
    healed += rolled.healed;
  }
  return { dice, healed };
}

/** Heals what the dice rolled and marks them spent. */
export function healFromHitDice(
  sheet: SheetData,
  spend: HitDiceSpend,
  healed: number,
  t: Translate,
  now: () => number,
): SheetData {
  const hp = sheet.character.hp;
  const count = spendTotal(spend);
  const entry = logMessage({ key: 'sheet.log.hitDice', values: { count } }, 'other', t, now);
  return {
    ...sheet,
    character: {
      ...sheet.character,
      hp: {
        ...hp,
        current: Math.min(hp.max, hp.current + healed),
        hitDiceSpent: withSpent(hp.hitDiceSpent, spend),
      },
    },
    rollLog: appendLogs(sheet.rollLog, [entry], now),
  };
}

/** The features a rest can run. */
export function restActions(sheet: SheetData, trigger: RestTrigger): ActionDetail[] {
  return sheet.actions.filter((action) => action.trigger === trigger);
}

export function restActionUsed(sheet: SheetData, action: ActionDetail): boolean {
  if (action.oncePer === null || action.oncePer === undefined) return false;
  const use = sheet.actionUses.find((entry) => entry.action === action.ref);
  if (use === undefined) return false;
  if (action.oncePer === 'short_rest') {
    return use.shortRestGeneration >= sheet.character.rests.short;
  }
  return use.longRestGeneration >= sheet.character.rests.long;
}

/** A rest feature that restores points or slots. It never rolls: the
 *  counters move and the feature is marked used for this rest. The sheet itself
 *  when it was already used. */
export function runRestAction(sheet: SheetData, action: ActionDetail): SheetData {
  if (restActionUsed(sheet, action)) return sheet;
  const context = resourceContext(sheet);
  let next = sheet;
  for (const step of action.steps) {
    if (step.kind === 'regain' && step.resource !== null) {
      next = adjustResource(next, step.resource, -stepAmount(step, context));
    }
    if (step.kind === 'spend' && step.resource !== null) {
      next = adjustResource(next, step.resource, step.amount ?? 1);
    }
  }
  if (action.slotRestore !== null && action.slotRestore !== undefined) {
    next = restoreSlots(next, action.slotRestore);
  }
  return { ...next, actionUses: markActionUsed(next, action) };
}

/** Records the rest count the feature was used at. */
export function markActionUsed(sheet: SheetData, action: ActionDetail): CharacterActionUse[] {
  const uses = sheet.actionUses;
  if (action.oncePer === null || action.oncePer === undefined) return [...uses];
  const existing = uses.find((entry) => entry.action === action.ref);
  const next: CharacterActionUse = {
    action: action.ref,
    shortRestGeneration: existing?.shortRestGeneration ?? 0,
    longRestGeneration: existing?.longRestGeneration ?? 0,
  };
  if (action.oncePer === 'short_rest') {
    next.shortRestGeneration = sheet.character.rests.short;
  } else {
    next.longRestGeneration = sheet.character.rests.long;
  }
  return [...uses.filter((entry) => entry.action !== action.ref), next];
}

/** Restores the highest slots the budget allows. The pips stay editable, so
 *  a player who wanted a lower slot can move it back. */
export function restoreSlots(sheet: SheetData, restore: SheetSlotRestore): SheetData {
  const maxima = sheet.spellSlotMax.filter((entry) => entry.pool === restore.pool);
  let budget = slotBudget(restore, maxima, resourceContext(sheet));
  const spends = sheet.spellSlots.map((entry) => ({ ...entry }));
  const levels = maxima
    .map((entry) => entry.level)
    .filter((level) => restore.maxSlotLevel === null || level <= restore.maxSlotLevel)
    .sort((left, right) => right - left);
  for (const level of levels) {
    const row = spends.find((entry) => entry.pool === restore.pool && entry.slotLevel === level);
    if (row === undefined) continue;
    const count = Math.min(row.spent, Math.floor(budget / level));
    if (count <= 0) continue;
    budget -= count * level;
    row.spent = Math.max(0, row.spent - count);
  }
  return { ...sheet, spellSlots: spends };
}
