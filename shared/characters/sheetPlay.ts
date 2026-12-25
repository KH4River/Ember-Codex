import type { MessageRef } from '../i18n/messages';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type { ActionDetail, ActionStep, SheetData } from '../models/Sheet';
import { spellCastAt } from './actions';
import type { RollMode } from './advantage';
import { rollD20 } from './combat';
import { liveEffects } from './derive';
import { applyAction, applyCost } from './sheetCombat';
import { d20Dice, d20Formula, type RollDisplay } from './sheetDice';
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
import { rollBonus, rollContext, rollScopes, skillSlug } from './sheetRolls';
import { ACTIVATION_LABELS } from './sheetText';
import { actionOverrideFor } from './sheetViews';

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
  return { ...step, effect: null, condition: null, healsSelf: false };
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
  return {
    display: outcome.display,
    spent: outcome.spent,
    commit: (current) =>
      applyAction(current, action, step, outcome.entries, effects, env.render, env.t, env.now),
  };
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
  const roll = rollD20(check.modifier + fired.bonus.modifier - exhaustionPenalty(sheet), mode, env.random);
  const riders = rollEffectDice(fired.bonus.dice, env);
  const total = roll.total + riders.total;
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
      return { ...current, rollLog: appendLogs(current.rollLog, [entry], env.now) };
    },
  };
}
