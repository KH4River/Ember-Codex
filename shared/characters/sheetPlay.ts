import type { MessageKey } from '../i18n/en';
import type { MessageRef } from '../i18n/messages';
import type { CharacterRollLogEntry } from '../models/Character';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type { ActionDetail, ActionStep, PackOwnSave, SheetData } from '../models/Sheet';
import { spellCastAt } from './actions';
import type { RollMode } from './advantage';
import { rollD20 } from './combat';
import { effectiveAbilityScore, liveEffects } from './derive';
import { applyAction, applyCost } from './sheetCombat';
import { d20Dice, d20Formula, randomFace, type RollDisplay } from './sheetDice';
import { withHealing } from './sheetHp';
import { appendLogs, logMessage } from './sheetLog';
import {
  reactionOutcome,
  rollCard,
  rollDetail,
  rollEffectDice,
  rollsFor,
  withDamageType,
  type DeferredRoll,
  type RollEnv,
} from './sheetOutcomes';
import { markActionUsed, restActionUsed, type Spent } from './sheetRest';
import { exhaustionPenalty } from './sheetExhaustion';
import { recoverOnInitiative } from './sheetResources';
import {
  rollBonus,
  rollContext,
  rollScopes,
  saveModifier,
  saveProficient,
  skillSlug,
} from './sheetRolls';
import { ACTIVATION_LABELS } from './sheetText';
import { d20Rules, flooredTotal, hasTrait, slotHealing, slotSpent } from './sheetTraits';
import { actionOverrideFor, resourceForAction } from './sheetViews';

/** A pressed action that has not happened yet: nothing is spent or applied. */
export interface PlayStep {
  action: ActionDetail;
  step: ActionStep;
  effects: readonly ActionStep[];
}

export interface StepResult {
  display: RollDisplay | null;
  commit: (sheet: SheetData) => SheetData;
  spent: Spent;
}

/** A spell's one cast at the chosen slot: its attack when it has one, otherwise
 *  the damage, healing or effect it produces. Every other effect step starts in
 *  the same press. */
export function spellStep(
  action: ActionDetail,
  spellLevel: number,
  castLevel: number,
  damageType: string | null,
): PlayStep | null {
  let cast = action;
  if (castLevel >= spellLevel) cast = spellCastAt(action, castLevel);
  cast = withDamageType(cast, damageType);
  const step =
    cast.steps.find((entry) => entry.kind === 'attack') ??
    cast.steps.find((entry) => entry.damage.length > 0) ??
    cast.steps.find((entry) => entry.kind === 'heal') ??
    cast.steps.find((entry) => entry.kind === 'apply_effect') ??
    cast.steps[0];
  if (step === undefined) return null;
  const effects = cast.steps.filter((entry) => entry.kind === 'apply_effect' && entry !== step);
  return { action: cast, step, effects };
}

/** A row's one roll: its attack when it has one, then its save or check,
 *  otherwise the first step, so a row never loses its way in. */
export function primaryStep(action: ActionDetail): PlayStep | null {
  const step =
    action.steps.find((entry) => entry.kind === 'attack') ??
    action.steps.find((entry) => entry.kind === 'save' || entry.kind === 'check') ??
    action.steps[0];
  if (step === undefined) return null;
  const effects = action.steps.filter((entry) => entry.kind === 'spend' && entry !== step);
  return { action, step, effects };
}

export function asksOnSelf(play: PlayStep): boolean {
  return [play.step, ...play.effects].some((step) => step.askOnSelf);
}

/** The spell still runs its time and holds concentration, but changes nothing
 *  on this sheet. */
export function castElsewhere(play: PlayStep): PlayStep {
  return {
    action: play.action,
    step: stepElsewhere(play.step),
    effects: play.effects.map(stepElsewhere),
  };
}

function stepElsewhere(step: ActionStep): ActionStep {
  if (!step.askOnSelf) return step;
  const healsOther = step.kind === 'heal' && step.temporary !== true;
  return { ...step, effect: null, condition: null, healsSelf: false, healsOther };
}

/** Rolls the step and says how to write it. Null when there is nothing to roll
 *  and no effect to start. */
export function resolveStep(
  sheet: SheetData,
  play: PlayStep,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): StepResult | null {
  const { action, step, effects } = play;
  const outcome = rollsFor(sheet, action, step, mode, spent, env);
  // An applied effect logs itself, so it is the one step with no roll entry.
  const appliesEffect = step.kind === 'apply_effect' || effects.length > 0;
  if (outcome.entries.length === 0 && !appliesEffect) return null;
  const { cast, entry } = recallSlot(sheet, action, env);
  const entries = [...outcome.entries];
  if (entry !== null) entries.push(entry);
  return {
    display: outcome.display,
    spent: outcome.spent,
    commit: (current) => {
      const next = applyAction(current, cast, step, entries, effects, env.render, env.t, env.now);
      return healCaster(next, action, step, env);
    },
  };
}

/** Spell Recall reaches the slots up to this level. */
const RECALLED_LEVEL = 4;

/** A slot is kept when a d4 rolls its level: the cast then costs none. */
function recallSlot(
  sheet: SheetData,
  action: ActionDetail,
  env: RollEnv,
): { cast: ActionDetail; entry: CharacterRollLogEntry | null } {
  const level = slotSpent(action);
  const recalls = action.source === 'spell' && hasTrait(liveEffects(sheet), 'spell_recall');
  if (!recalls || level === null || level > RECALLED_LEVEL) return { cast: action, entry: null };
  const roll = randomFace(4, env.random);
  const kept = roll === level;
  let key: MessageKey = 'sheet.log.slotSpent';
  if (kept) key = 'sheet.log.slotKept';
  const entry: CharacterRollLogEntry = {
    ...logMessage({ key, values: { level } }, 'other', env.t, env.now),
    formula: '1d4',
    total: roll,
  };
  if (!kept) return { cast: action, entry };
  const costs = action.costs.filter((cost) => cost.kind !== 'spell_slot');
  return { cast: { ...action, costs }, entry };
}

/** Blessed Healer: a slot spell that healed someone else heals its caster. */
function healCaster(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  env: RollEnv,
): SheetData {
  if (!step.healsOther) return sheet;
  const amount = slotHealing(liveEffects(sheet), 'heal_caster_bonus', action);
  if (amount === 0) return sheet;
  const entry = {
    ...logMessage({ key: 'sheet.log.casterHealed' }, 'damage', env.t, env.now),
    total: amount,
  };
  const healed = withHealing(sheet, amount);
  return { ...healed, rollLog: appendLogs(healed.rollLog, [entry], env.now) };
}

/** The DC rises with each use already spent of the pool the action costs. */
export function ownSaveDc(sheet: SheetData, action: ActionDetail, save: PackOwnSave): number {
  const pool = resourceForAction(sheet, action);
  return save.dc + (save.dcPerUse ?? 0) * (pool?.spent ?? 0);
}

/** The character's own save: it is paid for either way, and a success gives
 *  the hit points of the action's first step. */
export function ownSaveRoll(
  sheet: SheetData,
  action: ActionDetail,
  save: PackOwnSave,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): DeferredRoll {
  const effects = liveEffects(sheet);
  const dc = ownSaveDc(sheet, action, save);
  const check = {
    label: { key: 'sheet.log.ownSave', values: { action: env.render(action.name), dc } },
    modifier: saveModifier(sheet.character, save.ability, effects),
    kind: 'save',
    ability: save.ability,
    proficient: saveProficient(sheet.character, save.ability, effects),
    skill: null,
  } as const;
  const rolled = checkRoll(sheet, check, mode, spent, env);
  const succeeded = rolled.card.total >= dc;
  return {
    ...rolled,
    commit: (current) => {
      let next = rolled.commit(current);
      for (const cost of action.costs) next = applyCost(next, cost);
      if (!succeeded) return next;
      return withFirstStep(next, action, spent, env);
    },
  };
}

/** The first step on its own, with nothing left to pay. */
function withFirstStep(
  sheet: SheetData,
  action: ActionDetail,
  spent: Spent,
  env: RollEnv,
): SheetData {
  const step = action.steps[0];
  if (step === undefined) return sheet;
  const { entries } = rollsFor(sheet, action, step, 'normal', spent, env);
  const paid = { ...action, costs: [] };
  return applyAction(sheet, paid, step, entries, [], env.render, env.t, env.now);
}

/** A reaction row is one button: the reduction or the reroll is the whole
 *  effect. Null when the row is no reaction or has been used up. */
export function useReaction(
  sheet: SheetData,
  action: ActionDetail,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): StepResult | null {
  if (restActionUsed(sheet, action)) return null;
  const outcome = reactionOutcome(sheet, action, mode, env);
  if (outcome === null) return null;
  return {
    display: outcome.display,
    spent,
    commit: (current) => {
      let next: SheetData = {
        ...current,
        rollLog: appendLogs(current.rollLog, outcome.entries, env.now),
      };
      for (const cost of action.costs) next = applyCost(next, cost);
      return { ...next, actionUses: markActionUsed(next, action) };
    },
  };
}

/** An overridden standard action has no roll of its own: the log names the
 *  activation the effect gave it. */
export function useOverride(sheet: SheetData, action: ActionDetail, env: RollEnv): SheetData {
  const override = actionOverrideFor(sheet, action);
  if (override === null) return sheet;
  const message: MessageRef = {
    key: 'sheet.log.actionOverride',
    values: {
      action: env.render(action.name),
      activation: env.t({ key: ACTIVATION_LABELS[override.activation] }),
    },
  };
  const entry = logMessage(message, 'other', env.t, env.now);
  return { ...sheet, rollLog: appendLogs(sheet.rollLog, [entry], env.now) };
}

/** An ability check, a saving throw or initiative. `modifier` is the
 *  character's own bonus; an effect adds to it. */
export function checkRoll(
  sheet: SheetData,
  check: {
    label: MessageRef;
    modifier: number;
    kind: 'check' | 'save' | 'initiative';
    ability: AbilityCode | null;
    proficient: boolean;
    skill: Ref | null;
  },
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): DeferredRoll {
  const effects = liveEffects(sheet);
  const context = rollContext(sheet.character, effects, check.proficient, {
    skill: skillSlug(check.skill),
  });
  const scopes = rollScopes(check.kind, check.skill !== null);
  const fired = rollBonus(effects, scopes, check.ability, context, spent);
  const roll = rollD20(
    check.modifier + fired.bonus.modifier - exhaustionPenalty(sheet),
    mode,
    env.random,
    d20Rules(effects, check),
  );
  const riders = rollEffectDice(fired.bonus.dice, env);
  const total = flooredTotal(effects, check, roll.total + riders.total, (ability) =>
    effectiveAbilityScore(sheet.character, ability, effects),
  );
  const card = rollCard(check.label, d20Dice(roll), total, env);
  const detail = rollDetail(roll, fired.bonus, riders, effects, false, env.t);
  return {
    card,
    spent: fired.spent,
    commit: (current) => {
      const entry = {
        ...logMessage(check.label, check.kind, env.t, env.now),
        formula: d20Formula(roll.dice.length),
        total,
        detail,
      };
      const logged = { ...current, rollLog: appendLogs(current.rollLog, [entry], env.now) };
      if (check.kind !== 'initiative') return logged;
      return recoverOnInitiative(logged);
    },
  };
}
