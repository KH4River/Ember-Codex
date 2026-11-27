import type { AbilityCode } from '../models/ContentPack';
import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '../models/Character';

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

/** The final score: the base, the background bonuses and every ASI bonus. */
export function effectiveAbilityScore(character: Character, ability: AbilityCode): number {
  const base = character.abilities.find((entry) => entry.ability === ability)?.base ?? 10;
  return effectiveAbilityScoreFor(
    ability,
    base,
    character.backgroundAsi,
    character.asiBonuses,
  );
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
