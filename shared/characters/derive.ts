import type { MessageKey } from '../i18n/en';
import type { MessageRef } from '../i18n/messages';
import type {
  AbilityCode,
  ArmourType,
  PackRollCondition,
  PackSpellFilter,
  Ref,
} from '../models/ContentPack';
import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
  CharacterFeatureChoice,
} from '../models/Character';
import { ABILITY_CODES } from '../models/Character';
import { codeOf } from './sheetText';
import { exhaustionSpeedPenalty } from './sheetExhaustion';
import { armourSpeedPenalty, situationEffects, speedIsZero } from './sheetSituations';
import type {
  EffectRollScope,
  SenseKind,
  SheetData,
  SheetDerived,
  SheetEffect,
  SheetEffectArmourClass,
  SheetEffectSpeed,
  SheetEffectRollModifier,
  SheetItemContent,
  SheetSense,
  SheetSpeed,
  SpeedKind,
} from '../models/Sheet';

/** Rules-derived values that must not be typed in by the player: saving-throw
 *  proficiency and hit points come from the chosen class and ability scores. */

/** The final score from one base score and its two bonus sources. */
export function effectiveAbilityScoreFor(
  ability: AbilityCode,
  base: number,
  backgroundAsi: readonly CharacterBackgroundAsi[],
  asiBonuses: readonly CharacterAsiBonus[],
): number {
  const background = bonusFor(backgroundAsi, ability);
  const asi = bonusFor(asiBonuses, ability);
  return base + background + asi;
}

function bonusFor(
  bonuses: readonly { ability: AbilityCode; bonus: number }[],
  ability: AbilityCode,
): number {
  return bonuses
    .filter((entry) => entry.ability === ability)
    .reduce((sum, entry) => sum + entry.bonus, 0);
}

/** A feat's chosen bonus stops at the choice's own maximum, 20 when it names
 *  none, so the lower maximums are applied first. */
function withChosenBonuses(
  start: number,
  picks: readonly CharacterFeatureChoice[],
  ability: AbilityCode,
): number {
  const chosen = picks
    .filter((pick) => 'ability' in pick.payload && pick.payload.ability === ability)
    .map((pick) => ({ bonus: pick.bonus ?? 0, max: pick.bonusMax ?? 20 }))
    .sort((left, right) => left.max - right.max);
  let score = start;
  for (const { bonus, max } of chosen) {
    score = Math.max(score, Math.min(max, score + bonus));
  }
  return score;
}

/** The final score: the base, the background bonuses, every ASI bonus and the
 *  modifiers the character's own effects contribute. An effect's `amount` is
 *  a modifier delta, so it moves the score by twice that many points. */
export function effectiveAbilityScore(
  character: Character,
  ability: AbilityCode,
  effects: readonly SheetEffect[] = [],
): number {
  const base = character.abilities.find((entry) => entry.ability === ability)?.base ?? 10;
  let score = effectiveAbilityScoreFor(
    ability,
    base,
    character.backgroundAsi,
    character.asiBonuses,
  );
  score = withChosenBonuses(score, character.featureChoices, ability);
  for (const effect of effects) {
    for (const modifier of effect.abilityModifiers) {
      if (modifier.ability !== ability) continue;
      if (modifier.amount === 0) continue;
      if (score >= modifier.maxScore) continue;
      score = Math.min(modifier.maxScore, score + modifier.amount * 2);
    }
  }
  return score;
}

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** 2024: level 1 is the class die plus the CON modifier. Each level after that
 *  adds the fixed value (half the die + 1) plus CON. */
export function derivedHpMax(character: Character, hitDie: number, level: number): number {
  const max = derivedHpMaxForClasses(character, [{ hitDie, level }]);
  if (max === null) return 1;
  return max;
}

/** The same rule across classes: the first class's first level takes the full
 *  die, and every other class level -- including all of a second class -- takes
 *  the fixed value. */
export function derivedHpMaxForClasses(
  character: Character,
  classes: readonly { hitDie: number; level: number }[],
): number | null {
  const chosen = classes.filter((entry) => entry.level > 0);
  const first = chosen[0];
  if (first === undefined) return null;

  const modifier = abilityModifier(effectiveAbilityScore(character, 'CON'));
  const firstLevel = Math.max(1, first.hitDie + modifier);
  const firstExtraLevels = Math.max(0, first.level - 1);
  let max = firstLevel + firstExtraLevels * perLevelHp(first.hitDie, modifier);
  for (const entry of chosen.slice(1)) {
    max += entry.level * perLevelHp(entry.hitDie, modifier);
  }
  return max;
}

function perLevelHp(hitDie: number, modifier: number): number {
  return Math.max(1, Math.floor(hitDie / 2) + 1 + modifier);
}

/** A class grants exactly its own saving-throw proficiencies; the player does
 *  not choose them. Features that grant more are content-level and not part of
 *  the level-1 creation step. */
export function applyClassSavingThrows(
  abilities: readonly CharacterAbility[],
  savingThrows: readonly AbilityCode[],
): CharacterAbility[] {
  const proficient = new Set(savingThrows);
  return abilities.map((ability) => ({
    ...ability,
    proficient: proficient.has(ability.ability),
  }));
}

/** 2024 proficiency: +2, then +1 at levels 5, 9, 13 and 17. */
export function proficiencyBonusFor(level: number): number {
  return 2 + Math.floor((Math.max(1, level) - 1) / 4);
}

/** What the sheet displays. Everything here is computed from the character and
 *  the content definitions `loadSheet` supplies; the component does no rules. */
export function deriveSheet(sheet: SheetData): SheetDerived {
  const character = sheet.character;
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  const proficiencyBonus = proficiencyBonusFor(level);
  const effects = liveEffects(sheet);
  const score = (ability: AbilityCode): number =>
    effectiveAbilityScore(character, ability, effects);
  const abilityScores = Object.fromEntries(
    ABILITY_CODES.map((ability) => [ability, score(ability)]),
  ) as Record<AbilityCode, number>;
  const context = (proficient: boolean): RollContext => ({
    proficiencyBonus,
    proficient,
    abilityScores,
    level,
  });
  const dexterity = abilityModifier(score('DEX'));
  const baseArmourClass = armourClass(
    character,
    sheet.items,
    dexterity,
    effects,
    score,
    sheet.training.armourTypes.includes('shield'),
  );
  const lostFeet = exhaustionSpeedPenalty(sheet) + armourSpeedPenalty(sheet, abilityScores.STR);
  const halted = speedIsZero(sheet);
  const baseSpeed = reducedSpeed(speedWithEffects(sheet.speed, effects), lostFeet, halted);
  const speeds = speedsWithEffects(sheet.speed, effects).map((entry) => ({
    kind: entry.kind,
    value: reducedSpeed(entry.value, lostFeet, halted) ?? 0,
  }));
  const shownSpeeds = speeds.map((entry) => {
    if (entry.kind !== 'walk' || character.rules.speedOverride === null) return entry;
    return { kind: entry.kind, value: character.rules.speedOverride };
  });

  const skills = sheet.skills.map((skill) => {
    const pick = character.skills.find((entry) => entry.skill === skill.ref);
    const modifier = abilityModifier(score(skill.ability));
    const proficient = pick?.proficient === true || pick?.expertise === true;
    let total = modifier;
    if (pick?.proficient === true) total += proficiencyBonus;
    if (pick?.expertise === true) total += proficiencyBonus;
    total += effectRollBonus(
      effects,
      ['ability_check', 'skill_check'],
      skill.ability,
      { ...context(proficient), skill: codeOf(skill.ref) },
    ).modifier;
    return {
      ref: skill.ref,
      name: skill.name,
      ability: skill.ability,
      proficient: pick?.proficient === true,
      expertise: pick?.expertise === true,
      modifier: total,
    };
  });

  /** Whether the initiative roll already adds a proficiency bonus, which is
   *  what Alert gives it. A half-proficiency row (Jack of All Trades) must not
   *  stack on that. */
  const initiativeProficient = effects.some((effect) =>
    effect.rollModifiers.some(
      (roll) =>
        roll.scope === 'initiative' &&
        roll.kind === 'proficiency' &&
        (roll.when === null || conditionHolds(roll.when, context(false))),
    ),
  );
  /** Initiative is a DEX ability check, and one you cannot be proficient in
   *  except through a feat, so a skill-check row such as Jack of All Trades
   *  reaches it unless Alert already supplies the proficiency bonus. */
  const initiative =
    dexterity +
    effectRollBonus(
      effects,
      ['initiative', 'ability_check', 'skill_check'],
      'DEX',
      context(initiativeProficient),
    ).modifier;

  return {
    proficiencyBonus,
    armourClass: character.rules.armourClassOverride ?? baseArmourClass,
    armourClassBase: baseArmourClass,
    initiative,
    initiativeProficient,
    speed: character.rules.speedOverride ?? baseSpeed,
    speedBase: baseSpeed,
    speeds: shownSpeeds,
    senses: sensesWithEffects(effects),
    saves: savingThrows(character, proficiencyBonus, effects, context),
    skills,
    passives: skills.map((skill) => ({
      ref: skill.ref,
      name: skill.name,
      value: 10 + skill.modifier,
    })),
    spellcasting: spellcasting(sheet, proficiencyBonus, effects, context),
  };
}

/** The effects that are always on, the ones an open active row names, and what
 *  worn armour and current conditions do. */
export function liveEffects(sheet: SheetData): SheetEffect[] {
  return [...openEffects(sheet.effects, sheet.activeEffects), ...situationEffects(sheet)];
}

/** `effects` also lists what a spell or a button could open; closed means off. */
export function openEffects(
  effects: readonly SheetEffect[],
  activeEffects: SheetData['activeEffects'],
): SheetEffect[] {
  const open = new Set(activeEffects.map((active) => active.effect));
  return effects.filter(
    (effect) =>
      (!effect.requiresActive || open.has(effect.ref)) &&
      (effect.whileActive === undefined || open.has(effect.whileActive)),
  );
}

/** Exhaustion and heavy armour take feet off the Speed, never below 0; some
 *  conditions leave none. */
function reducedSpeed(speed: number | null, lost: number, halted: boolean): number | null {
  if (speed === null) return null;
  if (halted) return 0;
  return Math.max(0, speed - lost);
}

/** A speed effect adds to the species base; a manual override wins above. */
export function speedWithEffects(
  baseSpeed: number | null,
  effects: readonly SheetEffect[],
): number | null {
  if (baseSpeed === null) return null;
  let delta = 0;
  let multiplier = 1;
  for (const effect of effects) {
    for (const speed of effect.speeds) {
      if (speed.kind !== 'walk') continue;
      delta += speed.delta;
      multiplier = Math.max(multiplier, speed.multiplier ?? 1);
    }
  }
  return Math.max(0, baseSpeed + delta) * multiplier;
}

const SPEED_KINDS: readonly SpeedKind[] = ['fly', 'climb', 'swim', 'hover'];

/** Every movement mode an effect names, as the Speed it reaches: a mode's row
 *  is a delta from the creature's Speed, so Roving's Climb and Swim are 0. */
export function speedsWithEffects(
  baseSpeed: number | null,
  effects: readonly SheetEffect[],
): SheetSpeed[] {
  const walk = speedWithEffects(baseSpeed, effects);
  if (walk === null) return [];
  const rows: SheetSpeed[] = [{ kind: 'walk', value: walk }];
  for (const kind of SPEED_KINDS) {
    const named = effects.flatMap((effect) => effect.speeds.filter((speed) => speed.kind === kind));
    if (named.length === 0) continue;
    rows.push({ kind, value: modeSpeed(walk, named) });
  }
  return rows;
}

/** The better of a mode's own number and what it takes from the Speed. */
function modeSpeed(walk: number, rows: readonly SheetEffectSpeed[]): number {
  const fixed = rows.map((row) => row.fixed).filter((value) => value !== undefined);
  const relative = rows.filter((row) => row.fixed === undefined);
  if (relative.length === 0) return Math.max(...fixed);
  const delta = relative.reduce((sum, row) => sum + row.delta, 0);
  return Math.max(0, walk + delta, ...fixed);
}

const SENSE_KINDS: readonly SenseKind[] = [
  'darkvision',
  'blindsight',
  'tremorsense',
  'truesight',
  'magical_darkness',
];

/** The highest range the character has for each sense. */
export function sensesWithEffects(
  effects: readonly SheetEffect[],
): SheetSense[] {
  const ranges = new Map<SenseKind, number>();
  for (const effect of effects) {
    for (const sense of effect.senses) {
      const current = ranges.get(sense.kind) ?? 0;
      if (sense.rangeFeet > current) ranges.set(sense.kind, sense.rangeFeet);
    }
  }
  const rows: SheetSense[] = [];
  for (const kind of SENSE_KINDS) {
    const range = ranges.get(kind);
    if (range === undefined) continue;
    rows.push({ kind, rangeFeet: range });
  }
  return rows;
}

/** The lowest critical threshold an owned effect declares; 20 when none does. */
export function criticalThreshold(effects: readonly SheetEffect[]): number {
  let threshold = 20;
  for (const effect of effects) {
    if (effect.critThreshold === null) continue;
    threshold = Math.min(threshold, effect.critThreshold);
  }
  return threshold;
}

export type EffectRollMode = 'normal' | 'advantage' | 'disadvantage';

export interface EffectRollBonus {
  /** Flat modifiers that add to the d20 check. */
  modifier: number;
  mode: EffectRollMode;
  /** What the effects grant, before the two cancel each other in `mode`. */
  advantage: boolean;
  disadvantage: boolean;
  /** Dice riders, rolled by the caller so the sheet owns randomness. */
  dice: SheetEffectRollModifier[];
  /** Named contributions, for the log detail. The view renders them. */
  notes: MessageRef[];
  /** Limited riders that fired; the sheet remembers them by id. */
  usedTurn: number[];
  usedRest: number[];
  /** The weapon's damage dice are rolled twice, and the better roll kept. */
  rollTwice: boolean;
}

/** What a conditional roll modifier needs to know that the roll itself does
 *  not carry. Without it a row with a predicate is skipped, never guessed. */
export interface RollContext {
  proficiencyBonus: number;
  /** Whether the roll's own bonus already includes proficiency. */
  proficient: boolean;
  abilityScores: Readonly<Record<AbilityCode, number>>;
  /** The character's total level, for a `level` basis. */
  level: number;
  /** The skill the roll uses, by slug. */
  skill?: string;
  /** The kind of weapon the attack uses. */
  weaponRange?: 'melee' | 'ranged';
  /** The attack is an Unarmed Strike, which has no weapon dice. */
  unarmed?: boolean;
  /** The save keeps Concentration. */
  concentration?: boolean;
  /** The spell whose damage is rolled. */
  spell?: RolledSpell;
}

export interface RolledSpell {
  ref: Ref;
  level: number;
  classRef: Ref | null;
  school: string;
  damageTypes: readonly string[];
}

/** The effect modifiers that match a roll's scopes and ability. An advantage
 *  and a disadvantage cancel; a rider whose scope names an ability applies
 *  only to that ability. A base kind adds a fraction of the proficiency bonus,
 *  a level or an ability modifier. */
export function effectRollBonus(
  effects: readonly SheetEffect[],
  scopes: readonly EffectRollScope[],
  ability: AbilityCode | null,
  context?: RollContext,
  spent?: { turn: ReadonlySet<number>; rest: ReadonlySet<number> },
): EffectRollBonus {
  let modifier = 0;
  let advantage = false;
  let disadvantage = false;
  const dice: SheetEffectRollModifier[] = [];
  const notes: MessageRef[] = [];
  const usedTurn: number[] = [];
  const usedRest: number[] = [];
  let rollTwice = false;
  for (const effect of effects) {
    const name = effectName(effect);
    if (context?.concentration && keepsConcentration(effect)) {
      advantage = true;
      notes.push({ key: 'sheet.roll.effect.advantage', values: { effect: name } });
    }
    for (const roll of effect.rollModifiers) {
      if (!scopes.includes(roll.scope)) continue;
      if (roll.ability !== null && ability !== null && roll.ability !== ability) continue;
      if (roll.skill !== undefined && roll.skill !== context?.skill) continue;
      if (roll.weaponRange !== undefined && roll.weaponRange !== context?.weaponRange) continue;
      if (roll.spell !== undefined && !spellMatches(roll.spell, context?.spell, effect)) continue;
      if (roll.when !== null) {
        if (context === undefined) continue;
        if (!conditionHolds(roll.when, context)) continue;
      }
      // Only a weapon has damage dice to roll a second time.
      if (roll.kind === 'reroll_higher' && context?.unarmed === true) continue;
      if (roll.limit === 'turn' && spent?.turn.has(roll.id)) continue;
      if (roll.limit === 'rest' && spent?.rest.has(roll.id)) continue;
      if (roll.limit === 'turn') usedTurn.push(roll.id);
      if (roll.limit === 'rest') usedRest.push(roll.id);
      if (roll.kind === 'proficiency' || roll.kind === 'ability' || roll.kind === 'level') {
        if (context === undefined) continue;
        const contribution = basisContribution(roll, context);
        modifier += contribution;
        notes.push({
          key: 'sheet.roll.effect.flat',
          values: { effect: name, amount: signed(contribution) },
        });
        continue;
      }
      if (roll.kind === 'flat') {
        modifier += roll.amount;
        notes.push({
          key: 'sheet.roll.effect.flat',
          values: { effect: name, amount: signed(roll.amount) },
        });
        continue;
      }
      if (roll.kind === 'dice' && roll.dice !== null) {
        dice.push(roll);
        notes.push({
          key: 'sheet.roll.effect.dice',
          values: { effect: name, dice: roll.dice },
        });
        continue;
      }
      if (roll.kind === 'advantage') {
        advantage = true;
        notes.push({ key: 'sheet.roll.effect.advantage', values: { effect: name } });
        continue;
      }
      if (roll.kind === 'disadvantage') {
        disadvantage = true;
        notes.push({
          key: 'sheet.roll.effect.disadvantage',
          values: { effect: name },
        });
        continue;
      }
      if (roll.kind === 'auto_fail') {
        notes.push({ key: 'sheet.roll.effect.autoFail', values: { effect: name } });
        continue;
      }
      if (roll.kind === 'reroll_higher') rollTwice = true;
      notes.push({
        key: 'sheet.roll.effect.other',
        values: { effect: name, kind: roll.kind },
      });
    }
  }
  let mode: EffectRollMode = 'normal';
  if (advantage && !disadvantage) mode = 'advantage';
  if (disadvantage && !advantage) mode = 'disadvantage';
  return { modifier, mode, advantage, disadvantage, dice, notes, usedTurn, usedRest, rollTwice };
}

function keepsConcentration(effect: SheetEffect): boolean {
  return effect.traits?.some((trait) => trait.kind === 'concentration_advantage') === true;
}

function spellMatches(
  filter: PackSpellFilter,
  spell: RolledSpell | undefined,
  effect: SheetEffect,
): boolean {
  if (spell === undefined) return false;
  if (filter.picked === true && !effect.pickedSpells?.includes(spell.ref)) return false;
  if (filter.cantrip === true && spell.level > 0) return false;
  if (filter.class !== undefined && filter.class !== spell.classRef) return false;
  if (filter.school !== undefined && filter.school !== spell.school) return false;
  return filter.damageType === undefined || spell.damageTypes.includes(filter.damageType);
}

function effectName(effect: SheetEffect): string | { key: MessageKey } {
  if (effect.nameKey === undefined) return effect.name;
  return { key: effect.nameKey };
}

function conditionHolds(when: PackRollCondition, context: RollContext): boolean {
  if (when.kind === 'proficient') return context.proficient;
  if (when.kind === 'not_proficient') return !context.proficient;
  return context.abilityScores[when.ability] >= when.score;
}

/** The fraction of the basis the row adds, rounded down as the table does. */
function basisContribution(roll: SheetEffectRollModifier, context: RollContext): number {
  return Math.max(basisAmount(roll, context), roll.minAmount ?? Number.NEGATIVE_INFINITY);
}

function basisAmount(roll: SheetEffectRollModifier, context: RollContext): number {
  const { numerator, denominator } = roll.multiplier;
  if (roll.kind === 'proficiency') {
    return Math.floor((context.proficiencyBonus * numerator) / denominator);
  }
  if (roll.kind === 'level') {
    return Math.floor((context.level * numerator) / denominator);
  }
  // A deleted ability leaves `basis` null; a missing ability is no modifier.
  const score = roll.basis === null ? 10 : context.abilityScores[roll.basis];
  return Math.floor((abilityModifier(score) * numerator) / denominator);
}

export function signed(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

function savingThrows(
  character: Character,
  proficiencyBonus: number,
  effects: readonly SheetEffect[],
  context: (proficient: boolean) => RollContext,
) {
  const rows = [];
  for (const ability of ABILITY_CODES) {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
    const proficient =
      entry?.proficient === true ||
      effects.some((effect) => effect.saveProficiencies.includes(ability));
    const bonus = effectRollBonus(effects, ['save'], ability, context(proficient));
    rows.push({
      ability,
      proficient,
      modifier: (proficient ? modifier + proficiencyBonus : modifier) + bonus.modifier,
    });
  }
  return rows;
}

function spellcasting(
  sheet: SheetData,
  proficiencyBonus: number,
  effects: readonly SheetEffect[],
  context: (proficient: boolean) => RollContext,
) {
  const rows = [];
  for (const entry of sheet.classes) {
    if (entry.spellcastingAbility === null) continue;
    const modifier = abilityModifier(
      effectiveAbilityScore(sheet.character, entry.spellcastingAbility, effects),
    );
    const saveDc = effectRollBonus(
      effects,
      ['spell_save_dc'],
      entry.spellcastingAbility,
      context(false),
    ).modifier;
    const attack = effectRollBonus(
      effects,
      ['spell_attack'],
      entry.spellcastingAbility,
      context(false),
    ).modifier;
    rows.push({
      class: entry.ref,
      className: entry.name,
      ability: entry.spellcastingAbility,
      saveDc: 8 + proficiencyBonus + modifier + saveDc,
      attackBonus: proficiencyBonus + modifier + attack,
    });
  }
  return rows;
}

/** Light and medium armour cap the Dex bonus; heavy armour ignores it. A
 *  shield adds its own base value on top of the body armour, for a character
 *  trained with shields. An effect's
 *  formula replaces the unarmored base (Unarmored Defense, Mage Armor), and
 *  its bonus adds to the final AC (Shield). */
function armourClass(
  character: Character,
  items: readonly SheetItemContent[],
  dexterity: number,
  effects: readonly SheetEffect[],
  score: (ability: AbilityCode) => number,
  shieldTrained: boolean,
): number {
  let body: number | null = null;
  let bodyType: ArmourType | null = null;
  let shield = 0;
  let shieldHeld = false;
  for (const carried of character.items) {
    if (!carried.equipped) continue;
    const item = items.find((entry) => entry.ref === carried.item);
    const armour = item?.armour;
    if (armour === null || armour === undefined) continue;
    if (armour.type === 'shield') {
      shieldHeld = true;
      if (shieldTrained) shield = Math.max(shield, armour.baseAc);
      continue;
    }
    let dexBonus = dexterity;
    if (armour.maxDexBonus !== null) dexBonus = Math.min(dexterity, armour.maxDexBonus);
    const candidate = armour.baseAc + dexBonus;
    if (body === null || candidate > body) {
      body = candidate;
      bodyType = armour.type;
    }
  }

  const blockedByHeavy = (gate: boolean): boolean =>
    gate && (bodyType === 'medium' || bodyType === 'heavy');

  let base = body ?? 10 + dexterity;
  for (const effect of effects) {
    const formula = effect.armourClass;
    if (formula === null || formula.kind !== 'formula') continue;
    if (formula.requiresNoArmour && body !== null) continue;
    if (formula.requiresNoShield && shieldHeld) continue;
    if (blockedByHeavy(formula.requiresNoHeavyArmour)) continue;
    base = Math.max(base, formulaValue(formula, score));
  }

  let total = base + shield;
  for (const effect of effects) {
    const bonus = effect.armourClass;
    if (bonus === null || bonus.kind !== 'bonus') continue;
    if (bonus.requiresNoArmour && body !== null) continue;
    if (bonus.requiresNoShield && shieldHeld) continue;
    if (blockedByHeavy(bonus.requiresNoHeavyArmour)) continue;
    if (bonus.requiresArmour === true && body === null) continue;
    total += formulaValue(bonus, score);
  }
  for (const effect of effects) {
    const minimum = effect.armourClass;
    if (minimum === null || minimum.kind !== 'minimum') continue;
    total = Math.max(total, minimum.base);
  }
  return total;
}

/** `base` plus the modifiers of the named abilities; a bonus that names INT is
 *  how Bladesong adds the Intelligence modifier to AC. */
function formulaValue(
  formula: SheetEffectArmourClass,
  score: (ability: AbilityCode) => number,
): number {
  let value = formula.base;
  for (const ability of formula.abilities) value += abilityModifier(score(ability));
  return value;
}
