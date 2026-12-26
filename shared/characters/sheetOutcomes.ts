import type { MessageKey } from '../i18n/en';
import type { MessageRef } from '../i18n/messages';
import type { CharacterRollLogEntry } from '../models/Character';
import type {
  ActionDetail,
  ActionStep,
  EffectRollScope,
  PackResourceTerm,
  SheetActionMitigation,
  SheetActionReroll,
  SheetData,
  SheetEffect,
  SheetEffectRollModifier,
} from '../models/Sheet';
import type { AbilityCode } from '../models/ContentPack';
import type { Translate } from '../packs/diagnostics';
import { mitigationFlat, rerollBonus, spellActionRef, spellCastAt } from './actions';
import type { RollMode } from './advantage';
import {
  abilityModifier,
  resolveDeathSave,
  resourceMax as termsMax,
  rollD20,
  rollDice,
  type D20Roll,
  type DiceRoll,
  type RandomSource,
  type ResourceContext,
} from './combat';
import {
  type RolledSpell,
  criticalThreshold,
  effectiveAbilityScore,
  liveEffects,
  signed,
  type EffectRollBonus,
} from './derive';
import {
  d20Dice,
  d20Formula,
  diceSides,
  diceSum,
  type RollDie,
  type RollDisplay,
  type RollLine,
} from './sheetDice';
import { effectName, withoutConcentration } from './sheetCombat';
import { applyDeathSave } from './sheetHp';
import { appendLogs, logMessage } from './sheetLog';
import type { Spent } from './sheetRest';
import { exhaustionPenalty } from './sheetExhaustion';
import { resourceContext } from './sheetResources';
import {
  attackModifier,
  attackScopes,
  isModeNote,
  skillSlug,
  proficiencyBonus,
  rollBonus,
  rollContext,
  rollScopes,
  saveModifier,
  saveProficient,
} from './sheetRolls';
import { damageLabel, join, type RenderText } from './sheetText';
import {
  d20Rules,
  flooredTotal,
  healsMaximum,
  slotHealing,
  traitOf,
  type D20Test,
} from './sheetTraits';

/** What a roll needs from outside the sheet: the words, the clock, the dice,
 *  and why a pair of d20 was thrown, when it was. */
export interface RollEnv {
  t: Translate;
  render: RenderText;
  now: () => number;
  random: RandomSource;
  why: string | null;
}

/** The log rows a roll writes and the banner it shows. */
export interface RollOutcome {
  entries: CharacterRollLogEntry[];
  display: RollDisplay | null;
}

/** A roll that may fire a once-per-turn or once-per-rest rider: the caller
 *  keeps `spent` once the roll runs. */
export interface SpendingOutcome extends RollOutcome {
  spent: Spent;
}

/** Only a pair of dice needs saying why it was thrown. */
function pairReason(dice: readonly RollDie[], why: string | null): string | undefined {
  if (!dice.some((die) => die.kept)) return undefined;
  return why ?? undefined;
}

/** The faces plus what the sheet adds to them must equal the total on
 *  screen, so the banner shows the arithmetic as well as the answer. */
export function rollCard(
  label: MessageRef,
  dice: RollDie[],
  total: number,
  env: RollEnv,
  extra: RollLine[] = [],
): RollDisplay {
  return {
    label: env.t(label),
    dice,
    modifier: total - diceSum(dice),
    total,
    extra,
    why: pairReason(dice, env.why),
  };
}

/** Effect dice are part of the logged total; the log still names each one. */
export function rollEffectDice(
  dice: readonly SheetEffectRollModifier[],
  env: RollEnv,
): { total: number; notes: string[] } {
  let total = 0;
  const notes: string[] = [];
  for (const rider of dice) {
    if (rider.dice === null) continue;
    const roll = rollDice(rider.dice, env.random);
    if (roll === null) continue;
    total += roll.total;
    if (rider.damageType === null) {
      notes.push(rider.dice);
      continue;
    }
    notes.push(`${rider.dice} ${damageLabel(rider.damageType, env.t)}`);
  }
  return { total, notes };
}

/** A d20 with advantage logs both dice, and every named modifier stays in the
 *  detail instead of being silently folded into the total. */
export function rollDetail(
  roll: Pick<D20Roll, 'dice' | 'natural' | 'rerolled' | 'raised'>,
  bonus: EffectRollBonus,
  riders: { total: number; notes: string[] },
  effects: readonly SheetEffect[],
  attack: boolean,
  t: Translate,
): string | null {
  const parts: string[] = [];
  if (roll.dice.length > 1) parts.push(`d20: ${roll.dice.join(', ')}`);
  if (roll.rerolled) parts.push(t({ key: 'sheet.log.rerolledOne' }));
  if (roll.raised) {
    parts.push(t({ key: 'sheet.log.raisedDie', values: { value: roll.natural } }));
  }
  if (attack) {
    const threshold = criticalThreshold(effects);
    if (roll.natural >= threshold) {
      parts.push(t({ key: 'sheet.log.critical', values: { threshold } }));
    } else if (roll.natural === 1) {
      parts.push(t({ key: 'sheet.log.naturalOne' }));
    }
  }
  const single = roll.dice.length === 1;
  for (const note of bonus.notes) {
    if (single && isModeNote(note)) continue;
    parts.push(t(note));
  }
  for (const note of riders.notes) parts.push(note);
  if (parts.length === 0) return null;
  return parts.join(' · ');
}

function withDc(dc: number | null, detail: string | null, t: Translate): string | null {
  if (dc === null) return detail;
  return join(t({ key: 'sheet.dcOnly', values: { dc } }), detail);
}

/** A heal or damage step's value bonus, beside its dice. */
export function withDamageBonus(dice: string, bonus: number): string {
  if (bonus === 0) return dice;
  if (bonus > 0) return `${dice}+${bonus}`;
  return `${dice}${bonus}`;
}

/** The damage each of a step's rows deals, as the DMG column prints it. */
export function damageForStep(sheet: SheetData, action: ActionDetail, step: ActionStep): string {
  const flat = flatDamage(sheet, step);
  const effects = damageEffects(sheet, action, step, NOTHING_SPENT).bonus.modifier;
  return step.damage
    .map((damage, index) => {
      if (index === 0) return withDamageBonus(damage.dice, flat + effects);
      return withDamageBonus(damage.dice, flat);
    })
    .join(' + ');
}

const NOTHING_SPENT: Spent = { turn: new Set(), rest: new Set() };

/** What every damage row of a step adds to its dice. */
function flatDamage(sheet: SheetData, step: ActionStep): number {
  return step.damageBonus + stepBonusValue(step, resourceContext(sheet));
}

/** What the open effects add to a step's first damage row. */
function damageEffects(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  spent: Spent,
): ReturnType<typeof rollBonus> {
  const effects = liveEffects(sheet);
  let scopes: EffectRollScope[] = ['spell_damage'];
  if (step.kind === 'attack' && step.proficiency !== 'spell') scopes = ['weapon_damage'];
  const context = rollContext(sheet.character, effects, false, {
    weaponRange: step.weaponRange,
    unarmed: action.source === 'unarmed',
    spell: rolledSpell(sheet, action, step),
  });
  return rollBonus(effects, scopes, step.ability, context, spent);
}

function rollLogKey(step: ActionStep): MessageKey {
  if (step.kind === 'damage') return 'sheet.log.actionDamage';
  if (step.temporary) return 'sheet.log.actionTempHp';
  return 'sheet.log.actionHeal';
}

function stepBonusValue(step: ActionStep, context: ResourceContext): number {
  const bonus = step.valueBonus;
  if (bonus === undefined || bonus === null) return 0;
  const terms: PackResourceTerm[] = [
    {
      kind: bonus.kind,
      amount: bonus.amount,
      ability: bonus.ability,
      class: bonus.class,
      multiplier: bonus.multiplier,
    },
  ];
  if (bonus.plusAbility !== undefined) {
    terms.push({ kind: 'ability_modifier', ability: bonus.plusAbility });
  }
  return termsMax(terms, context) ?? 0;
}

/** A number the player adds or subtracts at the table. */
function numberOutcome(action: ActionDetail, dice: string, env: RollEnv): RollOutcome {
  const roll = rollDice(dice, env.random);
  if (roll === null) return { entries: [], display: null };
  const label: MessageRef = {
    key: 'sheet.log.number',
    values: { action: env.render(action.name) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(label, 'other', env.t, env.now),
    formula: dice,
    total: roll.total,
  };
  const faces = roll.dice.map((value) => ({ sides: diceSides(dice), value }));
  return { entries: [entry], display: rollCard(label, faces, roll.total, env) };
}

function noteOutcome(action: ActionDetail, step: ActionStep, env: RollEnv): RollOutcome {
  if (step.dice !== null) return numberOutcome(action, step.dice, env);
  const values = { action: env.render(action.name), note: env.render(step.label) };
  return {
    entries: [logMessage({ key: 'sheet.log.note', values }, 'other', env.t, env.now)],
    display: null,
  };
}

function attackOutcome(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): SpendingOutcome {
  const character = sheet.character;
  const effects = liveEffects(sheet);
  const context = rollContext(character, effects, step.proficiency !== 'none', {
    weaponRange: step.weaponRange,
  });
  const fired = rollBonus(effects, attackScopes(step), step.ability, context, spent);
  const modifier = attackModifier(character, step, effects) + fired.bonus.modifier - exhaustionPenalty(sheet);
  const rules = d20Rules(effects, { kind: 'attack', ability: step.ability, proficient: false });
  const roll = rollD20(modifier, mode, env.random, rules);
  const riders = rollEffectDice(fired.bonus.dice, env);
  const total = roll.total + riders.total;
  const message: MessageRef = {
    key: 'sheet.log.attack',
    values: { action: env.render(action.name) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'attack', env.t, env.now),
    formula: d20Formula(roll.dice.length),
    total,
    detail: rollDetail(roll, fired.bonus, riders, effects, true, env.t),
  };
  return {
    entries: [entry],
    display: rollCard(message, d20Dice(roll), total, env),
    spent: fired.spent,
  };
}

function checkOutcome(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): SpendingOutcome {
  const character = sheet.character;
  const effects = liveEffects(sheet);
  const context = rollContext(character, effects, false, { skill: skillSlug(step.skill) });
  const scopes = rollScopes('check', step.skill != null);
  const fired = rollBonus(effects, scopes, step.ability, context, spent);
  let base = step.bonus;
  if (step.ability !== null) base = checkModifier(character, step, step.ability, effects);
  const test: D20Test = {
    kind: 'check',
    ability: step.ability,
    proficient: skillProficient(character, step),
  };
  const roll = rollD20(
    base + fired.bonus.modifier - exhaustionPenalty(sheet),
    mode,
    env.random,
    d20Rules(effects, test),
  );
  const riders = rollEffectDice(fired.bonus.dice, env);
  const detail = rollDetail(roll, fired.bonus, riders, effects, false, env.t);
  const total = flooredTotal(effects, test, roll.total + riders.total, (ability) =>
    effectiveAbilityScore(character, ability, effects),
  );
  const message: MessageRef = {
    key: 'sheet.log.check',
    values: { action: env.render(action.name) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'check', env.t, env.now),
    formula: d20Formula(roll.dice.length),
    total,
    detail: withDc(step.dc, detail, env.t),
  };
  return {
    entries: [entry],
    display: rollCard(message, d20Dice(roll), total, env),
    spent: fired.spent,
  };
}

function skillProficient(character: SheetData['character'], step: ActionStep): boolean {
  const pick = character.skills.find((entry) => entry.skill === step.skill);
  return pick?.proficient === true || pick?.expertise === true;
}

/** An ability check adds proficiency only from the skill it uses, never from
 *  the saving throw of its ability. */
function checkModifier(
  character: SheetData['character'],
  step: ActionStep,
  ability: AbilityCode,
  effects: readonly SheetEffect[],
): number {
  const pick = character.skills.find((entry) => entry.skill === step.skill);
  let modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
  if (pick?.proficient || pick?.expertise) modifier += proficiencyBonus(character);
  if (pick?.expertise) modifier += proficiencyBonus(character);
  return modifier;
}

/** A save is the target's to roll: only what has to be beaten is written. */
function saveOutcome(action: ActionDetail, step: ActionStep, env: RollEnv): RollOutcome {
  const message: MessageRef = {
    key: 'sheet.log.save',
    values: { action: env.render(action.name) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'save', env.t, env.now),
    detail: withDc(step.dc, null, env.t),
  };
  return { entries: [entry], display: null };
}

function diceOutcome(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  env: RollEnv,
): RollOutcome {
  const none: RollOutcome = { entries: [], display: null };
  if (step.dice === null) return none;
  const dice = step.dice;
  const effects = liveEffects(sheet);
  let least = 1;
  if (step.maximumDice || (restores(step) && healsMaximum(effects, action))) {
    least = diceSides(dice);
  }
  const roll = rollDice(dice, env.random, least);
  if (roll === null) return none;
  let bonus = step.damageBonus + stepBonusValue(step, resourceContext(sheet));
  if (restores(step)) bonus += slotHealing(effects, 'heal_slot_bonus', action);
  const total = roll.total + bonus;
  const message: MessageRef = {
    key: rollLogKey(step),
    values: { action: env.render(action.name) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'damage', env.t, env.now),
    formula: dice,
    total,
    detail: join(roll.dice.join(', '), bonus !== 0 ? signed(bonus) : ''),
  };
  const faces = roll.dice.map((value) => ({ sides: diceSides(dice), value }));
  return { entries: [entry], display: rollCard(message, faces, total, env) };
}

/** Temporary hit points are gained, never restored. */
function restores(step: ActionStep): boolean {
  return step.kind === 'heal' && step.temporary !== true;
}

function plainOutcome(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  env: RollEnv,
): RollOutcome {
  if (step.kind === 'damage' || step.kind === 'heal') return diceOutcome(sheet, action, step, env);
  if (step.kind === 'note' || step.kind === 'spend' || step.kind === 'regain') {
    return noteOutcome(action, step, env);
  }
  return { entries: [], display: null };
}

/** One entry per thing the step rolls, plus the dice the banner shows. An
 *  attack rolls its own damage too, because the pack declares the dice beside
 *  the attack; the banner shows the d20 that decided it. */
export function rollsFor(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): SpendingOutcome {
  if (step.kind === 'attack') return attackOutcome(sheet, action, step, mode, spent, env);
  if (step.kind === 'save') return { ...saveOutcome(action, step, env), spent };
  if (step.kind === 'check') return checkOutcome(sheet, action, step, mode, spent, env);
  return { ...plainOutcome(sheet, action, step, env), spent };
}

/** The damage a hit deals: one log row and one banner line per damage type,
 *  both built from the same roll so the two cannot drift. */
function damageRolls(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  spent: Spent,
  env: RollEnv,
): { entries: CharacterRollLogEntry[]; lines: RollLine[]; spent: Spent } {
  const fired = damageEffects(sheet, action, step, spent);
  const leastDie = leastDamageDie(liveEffects(sheet), step);
  const riders = rollEffectDice(fired.bonus.dice, env);
  const flat = flatDamage(sheet, step);
  const entries: CharacterRollLogEntry[] = [];
  const lines: RollLine[] = [];
  for (const [index, damage] of step.damage.entries()) {
    const roll = weaponDice(damage.dice, fired.bonus.rollTwice, leastDie, env);
    if (roll === null) continue;
    const extraModifier = index === 0 ? fired.bonus.modifier : 0;
    const extraDice = index === 0 ? riders.total : 0;
    const total = roll.total + flat + extraModifier + extraDice;
    const label = damageLabel(damage.type, env.t);
    let detail = label;
    if (index === 0 && riders.notes.length > 0) detail = join(label, riders.notes.join(' · '));
    if (roll.other !== null) {
      detail = join(detail, env.t({ key: 'sheet.log.rolledTwice', values: { other: roll.other } }));
    }
    entries.push({
      ...logMessage(
        { key: 'sheet.log.actionDamage', values: { action: env.render(action.name) } },
        'damage',
        env.t,
        env.now,
      ),
      formula: damage.dice,
      total,
      detail,
    });
    lines.push({
      label,
      dice: roll.dice.map((value) => ({ sides: diceSides(damage.dice), value })),
      modifier: flat + extraModifier,
      total,
    });
  }
  return { entries, lines, spent: fired.spent };
}

/** The dice of one damage row. Rolled twice, the better roll stands and `other`
 *  is the total it beat. */
function weaponDice(
  dice: string,
  twice: boolean,
  least: number,
  env: RollEnv,
): (DiceRoll & { other: number | null }) | null {
  const first = rollDice(dice, env.random, least);
  if (first === null) return null;
  if (!twice) return { ...first, other: null };
  const second = rollDice(dice, env.random, least) ?? first;
  if (second.total > first.total) return { ...second, other: first.total };
  return { ...first, other: second.total };
}

/** What a damage bonus for some spells only needs to know about this one. */
function rolledSpell(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
): RolledSpell | undefined {
  if (action.ownerKind !== 'spell') return undefined;
  const spell = sheet.spells.find((entry) => spellActionRef(entry) === action.ref);
  if (spell === undefined) return undefined;
  return {
    ref: spell.ref,
    level: spell.level,
    classRef: spell.classRef,
    school: spell.school,
    damageTypes: step.damage.map((damage) => damage.type),
  };
}

/** Great Weapon Fighting: the lowest value a die counts as while the weapon is
 *  held in two hands. */
function leastDamageDie(effects: readonly SheetEffect[], step: ActionStep): number {
  if (step.twoHanded !== true) return 1;
  return Math.max(1, ...effects.map((effect) => effect.weaponStyle?.twoHandedMinimum ?? 1));
}

/** A draining spell returns half of what it dealt, rounded down. */
function withDrain(
  action: ActionDetail,
  damage: { entries: CharacterRollLogEntry[]; lines: RollLine[] },
  env: RollEnv,
): { entries: CharacterRollLogEntry[]; lines: RollLine[] } {
  if (!action.healsHalf) return damage;
  const dealt = damage.lines.reduce((sum, line) => sum + line.total, 0);
  const total = Math.floor(dealt / 2);
  const message: MessageRef = {
    key: 'sheet.log.actionHeal',
    values: { action: env.render(action.name) },
  };
  const entry = { ...logMessage(message, 'damage', env.t, env.now), total };
  const line: RollLine = {
    label: env.t({ key: 'sheet.spell.regained' }),
    dice: [],
    modifier: 0,
    total,
  };
  return { entries: [...damage.entries, entry], lines: [...damage.lines, line] };
}

/** Damage on its own. An attack roll decides whether a hit lands; the dice
 *  come after it, so the two are separate presses and separate entries. The
 *  banner shows the first damage type with the rest beneath it. */
export function damageOutcome(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  spent: Spent,
  env: RollEnv,
): SpendingOutcome {
  const rolled = damageRolls(sheet, action, step, spent, env);
  const head = rolled.lines[0];
  if (head === undefined) return { entries: [], display: null, spent: rolled.spent };
  const damage = withDrain(action, rolled, env);
  const message: MessageRef = {
    key: 'sheet.log.actionDamage',
    values: { action: env.render(action.name) },
  };
  return {
    entries: damage.entries,
    display: rollCard(message, head.dice, head.total, env, damage.lines.slice(1)),
    spent: rolled.spent,
  };
}

function mitigationOutcome(
  action: ActionDetail,
  mitigation: SheetActionMitigation,
  context: ResourceContext,
  env: RollEnv,
): RollOutcome {
  const actionName = env.render(action.name);
  if (mitigation.operation === 'half') {
    const half = logMessage(
      { key: 'sheet.log.reactionHalf', values: { action: actionName } },
      'other',
      env.t,
      env.now,
    );
    return { entries: [half], display: null };
  }
  const formula = mitigation.dice;
  const roll = formula === null ? null : rollDice(formula, env.random);
  const flat = mitigationFlat(mitigation, context);
  const total = (roll?.total ?? 0) + flat;
  const message: MessageRef = {
    key: 'sheet.log.reactionReduce',
    values: { action: actionName, amount: total },
  };
  let detail: string | null = null;
  let faces: RollDie[] = [];
  if (roll !== null) {
    detail = join(roll.dice.join(', '), flat !== 0 ? signed(flat) : '');
    faces = roll.dice.map((value) => ({ sides: diceSides(formula ?? ''), value }));
  }
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'other', env.t, env.now),
    formula,
    total,
    detail,
  };
  return { entries: [entry], display: rollCard(message, faces, total, env) };
}

function rerollOutcome(
  action: ActionDetail,
  reroll: SheetActionReroll,
  context: ResourceContext,
  mode: RollMode,
  env: RollEnv,
): RollOutcome {
  const bonus = rerollBonus(reroll, context);
  const roll = rollD20(bonus, mode, env.random);
  const message: MessageRef = {
    key: 'sheet.log.reactionReroll',
    values: { action: env.render(action.name), bonus: signed(bonus) },
  };
  const entry: CharacterRollLogEntry = {
    ...logMessage(message, 'save', env.t, env.now),
    formula: d20Formula(roll.dice.length),
    total: roll.total,
    detail: join(roll.dice.join(', '), bonus !== 0 ? signed(bonus) : ''),
  };
  return { entries: [entry], display: rollCard(message, d20Dice(roll), roll.total, env) };
}

/** What a reaction row produces: the reduction or the reroll is the whole
 *  effect. The sheet logs it and never decides whether the attack hit. */
export function reactionOutcome(
  sheet: SheetData,
  action: ActionDetail,
  mode: RollMode,
  env: RollEnv,
): RollOutcome | null {
  const context = resourceContext(sheet);
  if (action.mitigation !== undefined && action.mitigation !== null) {
    return mitigationOutcome(action, action.mitigation, context, env);
  }
  if (action.reroll !== undefined && action.reroll !== null) {
    return rerollOutcome(action, action.reroll, context, mode, env);
  }
  return null;
}

/** The action with the damage type the caster chose, on every damage row. */
export function withDamageType(action: ActionDetail, type: string | null): ActionDetail {
  if (type === null) return action;
  return {
    ...action,
    steps: action.steps.map((step) => ({
      ...step,
      damage: step.damage.map((damage) => ({ ...damage, type: type as typeof damage.type })),
    })),
  };
}

/** The chosen slot replaces the base damage and the cost level; the step
 *  keeps its position, so the button that was pressed still rolls. */
export function castAt(
  action: ActionDetail,
  step: ActionStep,
  slotLevel: number | null,
  damageType: string | null,
): { action: ActionDetail; step: ActionStep } {
  const base = slotLevel === null ? action : spellCastAt(action, slotLevel);
  const typed = withDamageType(base, damageType);
  const index = action.steps.indexOf(step);
  const castStep = index === -1 ? step : typed.steps[index] ?? step;
  return { action: typed, step: castStep };
}

/** A spell's heal row at the level it is cast, with the cast it belongs to. */
export function healStepAt(
  action: ActionDetail,
  spellLevel: number,
  level: number,
): { cast: ActionDetail; step: ActionStep } | null {
  const cast = level > spellLevel ? spellCastAt(action, level) : action;
  const step = cast.steps.find((entry) => entry.kind === 'heal');
  if (step === undefined) return null;
  return { cast, step };
}

/** A concentration step replaces a live one under a different name. */
export function replacesConcentration(
  step: ActionStep,
  action: ActionDetail,
  sheet: SheetData,
  render: RenderText,
): boolean {
  if (step.kind !== 'apply_effect' || !step.concentration) return false;
  if (sheet.concentration === null) return false;
  return sheet.concentration.name !== effectName(action, step, render);
}

/** A save whose card is shown first and whose result is written afterwards.
 *  The caller applies `commit` to the sheet it holds at that moment, once, and
 *  never if the roll was cancelled. */
export interface DeferredRoll {
  card: RollDisplay;
  commit: (sheet: SheetData) => SheetData;
  spent: Spent;
}

/** The saving throw that keeps concentration after damage. A failure drops
 *  the concentration and the effect that carried it. */
export function concentrationSaveRoll(
  sheet: SheetData,
  pending: { dc: number },
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): DeferredRoll {
  const character = sheet.character;
  const effects = liveEffects(sheet);
  const context = rollContext(character, effects, saveProficient(character, 'CON', effects), {
    concentration: true,
  });
  const fired = rollBonus(effects, ['save'], 'CON', context, spent);
  const modifier = saveModifier(character, 'CON', effects) + fired.bonus.modifier - exhaustionPenalty(sheet);
  const rules = d20Rules(effects, { kind: 'save', ability: 'CON', proficient: false });
  const roll = rollD20(modifier, mode, env.random, rules);
  const failed = roll.total < pending.dc;
  const message: MessageRef = {
    key: 'sheet.log.concentrationSave',
    values: { dc: pending.dc },
  };
  const commit = (current: SheetData): SheetData => {
    const concentration = current.concentration;
    const entry: CharacterRollLogEntry = {
      ...logMessage(message, 'save', env.t, env.now),
      formula: d20Formula(roll.dice.length),
      total: roll.total,
      detailKey: failed ? 'sheet.log.concentrationFailed' : 'sheet.log.concentrationPassed',
    };
    const entries = [entry];
    if (failed && concentration !== null) {
      entries.push(
        logMessage(
          { key: 'sheet.log.concentrationBroken', values: { name: concentration.name } },
          'other',
          env.t,
          env.now,
        ),
      );
    }
    let activeEffects = current.activeEffects;
    if (failed && concentration !== null) {
      activeEffects = withoutConcentration(current.activeEffects, concentration);
    }
    return {
      ...current,
      concentration: failed ? null : concentration,
      activeEffects,
      rollLog: appendLogs(current.rollLog, entries, env.now),
    };
  };
  return {
    card: rollCard(message, d20Dice(roll), roll.total, env),
    commit,
    spent: fired.spent,
  };
}

/** A death save. The counts and the log row are written when the dice settle,
 *  so the player reads the pip before it fills. */
export function deathSaveRoll(
  sheet: SheetData,
  mode: RollMode,
  spent: Spent,
  env: RollEnv,
): DeferredRoll {
  const effects = liveEffects(sheet);
  const context = rollContext(sheet.character, effects, false);
  const fired = rollBonus(effects, ['death_save'], null, context, spent);
  const rules = d20Rules(effects, { kind: 'save', ability: null, proficient: false });
  const roll = rollD20(fired.bonus.modifier - exhaustionPenalty(sheet), mode, env.random, rules);
  const outcome = resolveDeathSave(
    { successes: sheet.combat.deathSaveSuccesses, failures: sheet.combat.deathSaveFailures },
    roll,
    traitOf(effects, 'death_save_twenty')?.amount,
  );
  return {
    card: rollCard({ key: 'sheet.log.deathSave' }, d20Dice(roll), roll.total, env),
    commit: (current) => applyDeathSave(current, outcome, roll, env.t, env.now),
    spent: fired.spent,
  };
}
