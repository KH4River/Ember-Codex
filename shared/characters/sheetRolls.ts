import type { MessageKey } from '../i18n/en';
import type { MessageRef } from '../i18n/messages';
import type { AdvantagePreference, RollKind } from '../models/Advantage';
import { ABILITY_CODES } from '../models/Character';
import type { AbilityCode, Ref } from '../models/ContentPack';
import type {
  ActionDetail,
  ActionStep,
  EffectRollScope,
  SheetData,
  SheetEffect,
  SkillSummary,
} from '../models/Sheet';
import type { Translate } from '../packs/diagnostics';
import { planRoll, type RollMode, type RollPlan } from './advantage';
import { abilityModifier } from './combat';
import {
  effectRollBonus,
  effectiveAbilityScore,
  liveEffects,
  proficiencyBonusFor,
  type EffectRollBonus,
  type RollContext,
  signed,
} from './derive';
import type { Spent } from './sheetRest';
import { codeOf, type RenderText } from './sheetText';

/** What a d20 roll needs to know before it is thrown. */
export interface D20Request {
  kind: RollKind;
  label: MessageRef;
  scopes: readonly EffectRollScope[];
  ability: AbilityCode | null;
  proficient: boolean;
  /** The skill a check uses, by slug. */
  skill?: string;
  /** The kind of weapon an attack uses. */
  weaponRange?: 'melee' | 'ranged';
  /** The save keeps Concentration. */
  concentration?: boolean;
}

function totalLevel(character: SheetData['character']): number {
  return character.classes.reduce((sum, entry) => sum + entry.level, 0);
}

/** One formula for the whole sheet: the same one `deriveSheet` uses, so a
 *  roll and the tile that shows the bonus cannot disagree. */
export function proficiencyBonus(character: SheetData['character']): number {
  return proficiencyBonusFor(totalLevel(character));
}

/** The ability score a roll uses: the character's, with the live effects. */
export function abilityScore(sheet: SheetData, ability: AbilityCode): number {
  return effectiveAbilityScore(sheet.character, ability, liveEffects(sheet));
}

export function saveProficient(
  character: SheetData['character'],
  ability: AbilityCode,
  effects: readonly SheetEffect[],
): boolean {
  const entry = character.abilities.find((row) => row.ability === ability);
  return (
    entry?.proficient === true ||
    effects.some((effect) => effect.saveProficiencies.includes(ability))
  );
}

export function saveModifier(
  character: SheetData['character'],
  ability: AbilityCode,
  effects: readonly SheetEffect[],
): number {
  const modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
  if (saveProficient(character, ability, effects)) {
    return modifier + proficiencyBonus(character);
  }
  return modifier;
}

/** Attack proficiency is not save proficiency: a weapon adds PB when the
 *  character is trained with its category, a spell attack always. */
export function attackModifier(
  character: SheetData['character'],
  step: ActionStep,
  effects: readonly SheetEffect[],
): number {
  if (step.ability === null) return step.bonus;
  const base =
    abilityModifier(effectiveAbilityScore(character, step.ability, effects)) + step.bonus;
  if (step.proficiency === 'none') return base;
  return base + proficiencyBonus(character);
}

/** The skill's own bonus without the effects: the roll adds those with the
 *  context the conditional rows need. `deriveSheet` prints the same total, so
 *  the row and the roll agree. */
export function skillBase(sheet: SheetData, skill: SkillSummary): number {
  const character = sheet.character;
  let base = abilityModifier(abilityScore(sheet, skill.ability));
  if (skill.proficient) base += proficiencyBonus(character);
  if (skill.expertise) base += proficiencyBonus(character);
  return base;
}

/** What a conditional modifier knows that the roll does not carry: the
 *  character's own numbers and whether this roll already adds proficiency. */
export function rollContext(
  character: SheetData['character'],
  effects: readonly SheetEffect[],
  proficient: boolean,
  situation: Pick<RollContext, 'skill' | 'weaponRange' | 'unarmed' | 'concentration' | 'spell'> = {},
): RollContext {
  const abilityScores = {} as Record<AbilityCode, number>;
  for (const ability of ABILITY_CODES) {
    abilityScores[ability] = effectiveAbilityScore(character, ability, effects);
  }
  return {
    proficiencyBonus: proficiencyBonus(character),
    proficient,
    abilityScores,
    level: totalLevel(character),
    skill: situation.skill,
    weaponRange: situation.weaponRange,
    unarmed: situation.unarmed,
    concentration: situation.concentration,
    spell: situation.spell,
  };
}

export function attackScopes(step: ActionStep): EffectRollScope[] {
  if (step.proficiency === 'spell') {
    return ['attack_roll', 'spell_attack', 'all_attacks'];
  }
  if (step.proficiency === 'weapon') {
    return ['attack_roll', 'weapon_attack', 'all_attacks'];
  }
  return ['attack_roll', 'all_attacks'];
}

export function rollScopes(
  kind: 'save' | 'check' | 'initiative',
  skill = false,
): EffectRollScope[] {
  if (kind === 'save') return ['save'];
  if (kind === 'initiative') return ['initiative', 'ability_check', 'skill_check'];
  if (skill) return ['ability_check', 'skill_check'];
  return ['ability_check'];
}

export function checkKind(kind: 'check' | 'save' | 'initiative', skill: boolean): RollKind {
  if (kind !== 'check') return kind;
  if (skill) return 'skill_check';
  return 'ability_check';
}

/** The slug a check's skill filter compares. */
export function skillSlug(skill: Ref | null | undefined): string | undefined {
  if (skill === null || skill === undefined) return undefined;
  return codeOf(skill);
}

export function isModeNote(note: MessageRef): boolean {
  return note.key === 'sheet.roll.effect.advantage' || note.key === 'sheet.roll.effect.disadvantage';
}

/** The d20 a step throws, or null for a step that throws none. */
export function d20Request(
  sheet: SheetData,
  action: ActionDetail,
  step: ActionStep,
  render: RenderText,
): D20Request | null {
  const values = { action: render(action.name) };
  if (step.kind === 'attack') {
    let kind: RollKind = 'weapon_attack';
    if (step.proficiency === 'spell') kind = 'spell_attack';
    return {
      kind,
      label: { key: 'sheet.log.attack', values },
      scopes: attackScopes(step),
      ability: step.ability,
      proficient: step.proficiency !== 'none',
      weaponRange: step.weaponRange,
    };
  }
  // A save is the target's to roll, never the character's.
  if (step.kind !== 'check') return null;
  return {
    kind: checkKind('check', false),
    label: { key: 'sheet.log.check', values },
    scopes: rollScopes('check'),
    ability: step.ability,
    proficient: false,
    skill: skillSlug(step.skill),
  };
}

/** What a roll would ask and suggest, without spending anything: a rider that
 *  would fire is listed in the preview, and only `rollBonus` marks it used. */
export function planD20(
  sheet: SheetData,
  request: D20Request,
  spent: Spent,
  preference: AdvantagePreference,
): { plan: RollPlan; preview: EffectRollBonus } {
  const effects = liveEffects(sheet);
  const context = rollContext(sheet.character, effects, request.proficient, request);
  const preview = effectRollBonus(effects, request.scopes, request.ability, context, spent);
  return { plan: planRoll(preference, preview), preview };
}

/** The effect bonus for one roll, with the riders it fires added to the set
 *  the caller keeps. The caller commits `spent` when the roll runs. */
export function rollBonus(
  effects: readonly SheetEffect[],
  scopes: readonly EffectRollScope[],
  ability: AbilityCode | null,
  context: RollContext,
  spent: Spent,
): { bonus: EffectRollBonus; spent: Spent } {
  const bonus = effectRollBonus(effects, scopes, ability, context, spent);
  let turn = spent.turn;
  let rest = spent.rest;
  if (bonus.usedTurn.length > 0) turn = new Set([...spent.turn, ...bonus.usedTurn]);
  if (bonus.usedRest.length > 0) rest = new Set([...spent.rest, ...bonus.usedRest]);
  return { bonus, spent: { turn, rest } };
}

function sourceName(note: MessageRef, t: Translate): string {
  const source = note.values?.['effect'] ?? '';
  if (typeof source === 'object') return t(source);
  return String(source);
}

/** Why the roll has the mode it has, for the dice banner. */
export function reasonFor(
  sheet: SheetData,
  mode: RollMode,
  kind: RollKind,
  preview: EffectRollBonus,
  preference: AdvantagePreference,
  t: Translate,
  /** Sources that are not effects, such as the skill a tool check uses. */
  granting: readonly string[] = [],
): string | null {
  if (mode === 'normal') return null;
  const label = t({ key: `advantage.mode.${mode}` });
  const sources = preview.notes
    .filter((note) => note.key === `sheet.roll.effect.${mode}`)
    .map((note) => sourceName(note, t))
    .concat(granting);
  if (sources.length > 0) {
    return t({
      key: 'advantage.reason.effects',
      values: { mode: label, source: sources.join(', ') },
    });
  }
  if (mode !== 'advantage' || preference !== 'always') {
    return t({ key: 'advantage.reason.choice', values: { mode: label } });
  }
  let key: MessageKey = 'advantage.reason.app';
  if (sheet.character.rules.rollPreferences?.[kind] !== undefined) {
    key = 'advantage.reason.character';
  }
  return t({ key, values: { mode: label, kind: t({ key: `advantage.kind.${kind}` }) } });
}

export interface SaveDc {
  dc: number;
  ability: AbilityCode | null;
}

/** What the attack adds to its d20, with the bonuses that always apply. */
export function hitBonus(sheet: SheetData, action: ActionDetail): number | null {
  const attack = action.steps.find((step) => step.kind === 'attack');
  if (attack === undefined) return null;
  const effects = liveEffects(sheet);
  const context = rollContext(sheet.character, effects, attack.proficiency !== 'none', {
    weaponRange: attack.weaponRange,
  });
  const bonus = effectRollBonus(effects, attackScopes(attack), attack.ability, context);
  return attackModifier(sheet.character, attack, effects) + bonus.modifier;
}

export function saveDc(action: ActionDetail): SaveDc | null {
  for (const step of action.steps) {
    const saved = step.kind === 'save' || step.kind === 'check';
    if (saved && step.dc !== null) return { dc: step.dc, ability: step.ability };
  }
  return null;
}

/** "+5", "15 DEX" or "15", as the desktop column prints it. */
export function hitText(sheet: SheetData, action: ActionDetail, t: Translate): string | null {
  const hit = hitBonus(sheet, action);
  if (hit !== null) return signed(hit);
  const save = saveDc(action);
  if (save === null) return null;
  if (save.ability === null) return String(save.dc);
  return t({ key: 'sheet.dcWithAbility', values: { dc: save.dc, ability: save.ability } });
}
