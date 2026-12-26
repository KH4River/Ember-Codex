import type { CharacterCondition, CharacterRollLogEntry } from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { ActionCost, ActionDetail, ActionStep, ActiveEffect, SheetData } from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import {
  durationFromRounds,
  durationRoundsFromProse,
  durationToRounds,
  nextTurn,
  tickConditions,
  tickEffects,
} from './combat';
import { liveEffects } from './derive';
import { appendLogs, logMessage } from './sheetLog';
import { endConcentration, withoutConcentration } from './sheetConcentration';
import { adjustResource, spendAmmunition, spendSlot } from './sheetResources';
import { withDeathSaves, withRegained } from './sheetHp';
import {
  EXHAUSTION,
  FATAL_EXHAUSTION,
  exhaustionLevel,
  loweredExhaustion,
  raisedExhaustion,
} from './sheetExhaustion';
import { codeOf, conditionName, type RenderText } from './sheetText';

export { endConcentration, withoutConcentration };

/** A fight that ended outside the app leaves the counter where it stopped;
 *  this starts it again without touching anything else. */
export function resetTurns(sheet: SheetData): SheetData {
  return { ...sheet, combat: { ...sheet.combat, round: 0, turn: 0 } };
}

/** One boundary, one button: ending the turn starts the next, so both expiry
 *  kinds tick in the same press. There is no party list to advance, so the
 *  counter is the player's own turn number. */
export function endTurn(sheet: SheetData, t: Translate, now: () => number): SheetData {
  const ended = tickEffects(sheet.activeEffects, 'turn_end');
  const started = tickEffects(ended.remaining, 'turn_start');
  const expired = [...ended.expired, ...started.expired];
  const expiredConditions = tickConditions(sheet.conditions);
  const endedConcentration = endsConcentration(expired, sheet);
  const entries = [
    ...expired.map((effect) =>
      logMessage({ key: 'sheet.log.ended', values: { name: effect.name } }, 'other', t, now),
    ),
    ...expiredConditions.expired.map((condition) =>
      logMessage(
        { key: 'sheet.log.ended', values: { name: conditionName(sheet, condition.condition, t) } },
        'other',
        t,
        now,
      ),
    ),
  ];
  let concentration = tickedConcentration(sheet, started.remaining);
  if (endedConcentration) concentration = null;
  return {
    ...sheet,
    activeEffects: started.remaining,
    concentration,
    conditions: expiredConditions.remaining,
    combat: nextTurn(sheet.combat),
    rollLog: appendLogs(sheet.rollLog, entries, now),
  };
}

/** The card's "left" is the effect's remaining count, which the turn tick
 *  decrements; the state and the effect cannot drift apart, and a state with
 *  no effect row still counts itself down. */
function tickedConcentration(
  sheet: SheetData,
  effects: readonly ActiveEffect[],
): SheetData['concentration'] {
  const concentration = sheet.concentration;
  if (concentration === null) return null;
  const effect = effects.find(
    (entry) => entry.concentration && entry.name === concentration.name,
  );
  if (effect !== undefined) return { ...concentration, remaining: effect.remaining };
  if (concentration.remaining === null) return concentration;
  const remaining = concentration.remaining - 1;
  if (remaining <= 0) return null;
  return { ...concentration, remaining };
}

function endsConcentration(
  expired: { concentration: boolean; name: string }[],
  sheet: SheetData,
): boolean {
  if (sheet.concentration === null) return false;
  return expired.some(
    (effect) => effect.concentration && effect.name === sheet.concentration?.name,
  );
}

/** The conditions that include Incapacitated, which breaks Concentration. */
const INCAPACITATING = new Set(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']);

/** What a condition does to the sheet beyond being listed: Incapacitated and
 *  every condition that includes it ends Concentration, and the sixth level of
 *  exhaustion kills. */
function afterCondition(
  sheet: SheetData,
  ref: Ref | null,
  t: Translate,
  now: () => number,
): SheetData {
  if (ref === null) return sheet;
  let next = sheet;
  if (INCAPACITATING.has(codeOf(ref))) next = endConcentration(next, t, now);
  if (exhaustionLevel(next.conditions) >= FATAL_EXHAUSTION) {
    next = { ...next, combat: withDeathSaves(next.combat, { successes: 0, failures: 3 }) };
  }
  return next;
}

/** A condition the player sets has no countdown; it lasts until removed. */
export function addCondition(
  sheet: SheetData,
  ref: Ref,
  t: Translate,
  now: () => number,
): SheetData {
  const conditions = withAppliedCondition(sheet.conditions, ref, null);
  return afterCondition({ ...sheet, conditions }, ref, t, now);
}

/** Removing exhaustion takes off one level; any other condition ends. */
export function removeCondition(sheet: SheetData, ref: Ref): SheetData {
  if (ref === EXHAUSTION) {
    return { ...sheet, conditions: loweredExhaustion(sheet.conditions) };
  }
  return { ...sheet, conditions: sheet.conditions.filter((entry) => entry.condition !== ref) };
}

/** Ending a concentration effect by hand ends the concentration with it. */
export function endEffect(
  sheet: SheetData,
  id: number,
  t: Translate,
  now: () => number,
): SheetData {
  const effect = sheet.activeEffects.find((entry) => entry.id === id);
  if (effect === undefined) return sheet;
  if (effect.concentration && effect.name === sheet.concentration?.name) {
    return endConcentration(sheet, t, now);
  }
  const message = { key: 'sheet.log.ended', values: { name: effect.name } } as const;
  return {
    ...sheet,
    activeEffects: sheet.activeEffects.filter((entry) => entry.id !== id),
    rollLog: appendLogs(sheet.rollLog, [logMessage(message, 'other', t, now)], now),
  };
}

/** A concentration saved with no round count can never be ended by the turn
 *  counter. Give it the count stored for the spell, or the one its prose
 *  prints when the backfill has not reached the row yet. */
export function withConcentrationDuration(sheet: SheetData): SheetData {
  const concentration = sheet.concentration;
  if (concentration === null) return sheet;
  if (concentration.remaining !== null) return sheet;
  if (concentration.spell === null) return sheet;
  const spell = sheet.spells.find((entry) => entry.ref === concentration.spell);
  if (spell === undefined) return sheet;
  const rounds = spell.durationRounds ?? durationRoundsFromProse(spell.duration);
  if (rounds === null) return sheet;
  const duration = durationFromRounds(rounds);
  return {
    ...sheet,
    concentration: { ...concentration, durationKind: duration.kind, remaining: rounds },
    activeEffects: sheet.activeEffects.map((effect) => {
      if (!effect.concentration || effect.name !== concentration.name) return effect;
      return {
        ...effect,
        durationKind: duration.kind,
        durationAmount: duration.amount ?? null,
        remaining: rounds,
      };
    }),
  };
}

/** What an effect step is called on the sheet: its own label, else the
 *  action's name. */
export function effectName(action: ActionDetail, step: ActionStep, render: RenderText): string {
  if (step.label.length === 0) return render(action.name);
  return render(step.label);
}

/** The action's owner is the effect's provenance: an effect a spell started
 *  follows the spell's name when a pack is rewritten, while a core action
 *  owns nothing and keeps the text it was given. */
function effectOwner(action: ActionDetail): {
  spell: Ref | null;
  feature: Ref | null;
  item: Ref | null;
} {
  if (action.ownerKind === 'spell') {
    return { spell: action.owner, feature: null, item: null };
  }
  if (action.ownerKind === 'feature') {
    return { spell: null, feature: action.owner, item: null };
  }
  if (action.ownerKind === 'item') {
    return { spell: null, feature: null, item: action.owner };
  }
  return { spell: null, feature: null, item: null };
}

/** An effect step that names a condition adds it to the tracked list with the
 *  step's countdown; an existing row is extended, not duplicated. Exhaustion
 *  is the one condition that stacks: it gains a level. */
export function withAppliedCondition(
  conditions: readonly CharacterCondition[],
  condition: Ref | null,
  remaining: number | null,
): CharacterCondition[] {
  if (condition === null) return [...conditions];
  const found = conditions.find((entry) => entry.condition === condition);
  if (found === undefined) {
    return [...conditions, { condition, remainingRounds: remaining, severity: 1 }];
  }
  if (condition === EXHAUSTION) return raisedExhaustion(conditions);
  return conditions.map((entry) =>
    entry.condition === condition
      ? { ...entry, remainingRounds: longerRemaining(entry.remainingRounds, remaining) }
      : entry,
  );
}

/** An indefinite condition stays indefinite; otherwise the longer count wins. */
function longerRemaining(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return Math.max(left, right);
}

/** Starts an effect step's window. A concentration effect replaces the one
 *  held, and a named condition joins the tracked list. */
export function applyEffect(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  render: RenderText,
  t: Translate,
  now: () => number,
): SheetData {
  const name = effectName(action, step, render);
  const owner = effectOwner(action);
  const id = sheet.activeEffects.reduce((max, effect) => Math.max(max, effect.id), 0) + 1;
  const remaining = step.duration === null ? null : durationToRounds(step.duration);
  const effect = {
    id,
    ...owner,
    effect: step.effect,
    name,
    durationKind: step.duration?.kind ?? 'manual',
    durationAmount: step.duration?.amount ?? null,
    remaining,
    expiresOn: step.duration?.expiresOn ?? 'turn_end',
    concentration: step.concentration,
    note: step.note,
    startedRound: sheet.combat.round,
  };
  let concentration = sheet.concentration;
  let activeEffects = sheet.activeEffects;
  if (step.concentration) {
    activeEffects = withoutConcentration(activeEffects, sheet.concentration);
    concentration = {
      ...owner,
      name,
      startedRound: sheet.combat.round,
      durationKind: effect.durationKind,
      remaining,
      note: step.note,
    };
  }
  const applied: SheetData = {
    ...sheet,
    activeEffects: [...activeEffects, effect],
    conditions: withAppliedCondition(sheet.conditions, step.condition, remaining),
    concentration,
    rollLog: appendLogs(
      sheet.rollLog,
      [logMessage({ key: 'sheet.log.applied', values: { name } }, 'other', t, now)],
      now,
    ),
  };
  return withoutImmune(afterCondition(applied, step.condition, t, now));
}

/** A condition the character has become immune to ends (Mindless Rage). */
function withoutImmune(sheet: SheetData): SheetData {
  const immune = new Set<Ref>();
  for (const effect of liveEffects(sheet)) {
    for (const modifier of effect.conditionModifiers) {
      if (modifier.relation === 'immune') immune.add(modifier.condition);
    }
  }
  return { ...sheet, conditions: sheet.conditions.filter((entry) => !immune.has(entry.condition)) };
}

export function applyCost(sheet: SheetData, cost: ActionCost): SheetData {
  if (cost.kind === 'resource' && cost.resource !== null) {
    return adjustResource(sheet, cost.resource, cost.amount);
  }
  if (cost.kind === 'spell_slot') {
    return spendSlot(sheet, cost.pool ?? 'spellcasting', cost.level ?? 1, cost.amount);
  }
  return sheet;
}

function withPoolStep(sheet: SheetData, step: ActionStep): SheetData {
  if (step.kind !== 'spend' && step.kind !== 'regain') return sheet;
  if (step.resource === null) return sheet;
  const amount = step.amount ?? 1;
  return adjustResource(sheet, step.resource, step.kind === 'spend' ? amount : -amount);
}

/** A roll also spends the action's costs and starts the effect its step
 *  declares; a spell cast also starts the effects its other steps declare.
 *  The app warns (the log says what happened) but never blocks. */
export function applyAction(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  entries: readonly CharacterRollLogEntry[],
  effects: readonly ActionStep[],
  render: RenderText,
  t: Translate,
  now: () => number,
): SheetData {
  let next: SheetData = { ...sheet, rollLog: appendLogs(sheet.rollLog, entries, now) };
  for (const cost of action.costs) next = applyCost(next, cost);
  for (const each of [step, ...effects]) next = withPoolStep(next, each);
  if (step.kind === 'attack' && action.ammunition !== undefined && action.ammunition !== null) {
    next = spendAmmunition(next, action.ammunition);
  }
  if (step.kind === 'apply_effect') next = applyEffect(next, action, step, render, t, now);
  if (step.healsSelf) next = withRegained(next, step.temporary === true, entries[0]?.total ?? 0);
  for (const effect of effects) {
    if (effect.kind === 'apply_effect') next = applyEffect(next, action, effect, render, t, now);
  }
  return next;
}
