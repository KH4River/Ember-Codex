import type { MessageRef } from '../i18n/messages';
import type { AbilityCode } from '../models/ContentPack';
import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '../models/Character';
import { ABILITY_CODES } from '../models/Character';
import type {
  EffectRollScope,
  SheetData,
  SheetDerived,
  SheetEffect,
  SheetEffectRollModifier,
  SheetItemContent,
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
  const score = (ability: AbilityCode): number =>
    effectiveAbilityScore(character, ability, sheet.effects);
  const dexterity = abilityModifier(score('DEX'));
  const baseArmourClass = armourClass(character, sheet.items, dexterity);
  const baseSpeed = speedWithEffects(sheet.speed, sheet.effects);

  const skills = sheet.skills.map((skill) => {
    const pick = character.skills.find((entry) => entry.skill === skill.ref);
    const modifier = abilityModifier(score(skill.ability));
    let total = modifier;
    if (pick?.proficient === true) total += proficiencyBonus;
    if (pick?.expertise === true) total += proficiencyBonus;
    return {
      ref: skill.ref,
      name: skill.name,
      ability: skill.ability,
      proficient: pick?.proficient === true,
      expertise: pick?.expertise === true,
      modifier: total,
    };
  });

  return {
    proficiencyBonus,
    armourClass: character.rules.armourClassOverride ?? baseArmourClass,
    armourClassBase: baseArmourClass,
    initiative: dexterity,
    speed: character.rules.speedOverride ?? baseSpeed,
    speedBase: baseSpeed,
    saves: savingThrows(character, proficiencyBonus, sheet.effects),
    skills,
    passives: skills.map((skill) => ({
      ref: skill.ref,
      name: skill.name,
      value: 10 + skill.modifier,
    })),
    spellcasting: spellcasting(sheet, proficiencyBonus),
  };
}

/** A speed effect adds to the species base; a manual override wins above. */
export function speedWithEffects(
  baseSpeed: number | null,
  effects: readonly SheetEffect[],
): number | null {
  if (baseSpeed === null) return null;
  const delta = effects.reduce((sum, effect) => sum + effect.speedDelta, 0);
  return Math.max(0, baseSpeed + delta);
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
  /** Dice riders, rolled by the caller so the sheet owns randomness. */
  dice: SheetEffectRollModifier[];
  /** Named contributions, for the log detail. The view renders them. */
  notes: MessageRef[];
}

/** The effect modifiers that match a roll's scopes and ability. An advantage
 *  and a disadvantage cancel; a rider whose scope names an ability applies
 *  only to that ability. */
export function effectRollBonus(
  effects: readonly SheetEffect[],
  scopes: readonly EffectRollScope[],
  ability: AbilityCode | null,
): EffectRollBonus {
  let modifier = 0;
  let advantage = false;
  let disadvantage = false;
  const dice: SheetEffectRollModifier[] = [];
  const notes: MessageRef[] = [];
  for (const effect of effects) {
    for (const roll of effect.rollModifiers) {
      if (!scopes.includes(roll.scope)) continue;
      if (roll.ability !== null && ability !== null && roll.ability !== ability) continue;
      if (roll.kind === 'flat') {
        modifier += roll.amount;
        notes.push({
          key: 'sheet.roll.effect.flat',
          values: { effect: effect.name, amount: signed(roll.amount) },
        });
        continue;
      }
      if (roll.kind === 'dice' && roll.dice !== null) {
        dice.push(roll);
        notes.push({
          key: 'sheet.roll.effect.dice',
          values: { effect: effect.name, dice: roll.dice },
        });
        continue;
      }
      if (roll.kind === 'advantage') {
        advantage = true;
        notes.push({ key: 'sheet.roll.effect.advantage', values: { effect: effect.name } });
        continue;
      }
      if (roll.kind === 'disadvantage') {
        disadvantage = true;
        notes.push({
          key: 'sheet.roll.effect.disadvantage',
          values: { effect: effect.name },
        });
        continue;
      }
      notes.push({
        key: 'sheet.roll.effect.other',
        values: { effect: effect.name, kind: roll.kind },
      });
    }
  }
  let mode: EffectRollMode = 'normal';
  if (advantage && !disadvantage) mode = 'advantage';
  if (disadvantage && !advantage) mode = 'disadvantage';
  return { modifier, mode, dice, notes };
}

function signed(value: number): string {
  if (value > 0) return `+${value}`;
  return `${value}`;
}

function savingThrows(
  character: Character,
  proficiencyBonus: number,
  effects: readonly SheetEffect[],
) {
  const rows = [];
  for (const ability of ABILITY_CODES) {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability, effects));
    const proficient = entry?.proficient === true;
    rows.push({
      ability,
      proficient,
      modifier: proficient ? modifier + proficiencyBonus : modifier,
    });
  }
  return rows;
}

function spellcasting(sheet: SheetData, proficiencyBonus: number) {
  const rows = [];
  for (const entry of sheet.classes) {
    if (entry.spellcastingAbility === null) continue;
    const modifier = abilityModifier(
      effectiveAbilityScore(sheet.character, entry.spellcastingAbility, sheet.effects),
    );
    rows.push({
      class: entry.ref,
      className: entry.name,
      ability: entry.spellcastingAbility,
      saveDc: 8 + proficiencyBonus + modifier,
      attackBonus: proficiencyBonus + modifier,
    });
  }
  return rows;
}

/** Light and medium armour cap the Dex bonus; heavy armour ignores it. A
 *  shield adds its own base value on top of the body armour. */
function armourClass(
  character: Character,
  items: readonly SheetItemContent[],
  dexterity: number,
): number {
  let body: number | null = null;
  let shield = 0;
  for (const carried of character.items) {
    if (!carried.equipped) continue;
    const item = items.find((entry) => entry.ref === carried.item);
    const armour = item?.armour;
    if (armour === null || armour === undefined) continue;
    if (armour.type === 'shield') {
      shield = Math.max(shield, armour.baseAc);
      continue;
    }
    let dexBonus = dexterity;
    if (armour.maxDexBonus !== null) dexBonus = Math.min(dexterity, armour.maxDexBonus);
    body = Math.max(body ?? 0, armour.baseAc + dexBonus);
  }
  if (body === null) body = 10 + dexterity;
  return body + shield;
}
