import type { AbilityCode } from '../models/ContentPack';
import type {
  Character,
  CharacterAbility,
  CharacterAsiBonus,
  CharacterBackgroundAsi,
} from '../models/Character';
import { ABILITY_CODES } from '../models/Character';
import type { SheetData, SheetDerived, SheetItemContent } from '../models/Sheet';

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
  const dexterity = abilityModifier(effectiveAbilityScore(character, 'DEX'));

  const skills = sheet.skills.map((skill) => {
    const pick = character.skills.find((entry) => entry.skill === skill.ref);
    const modifier = abilityModifier(effectiveAbilityScore(character, skill.ability));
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
    armourClass: character.rules.armourClassOverride ?? armourClass(character, sheet.items, dexterity),
    initiative: dexterity,
    speed: character.rules.speedOverride ?? sheet.speed,
    saves: savingThrows(character, proficiencyBonus),
    skills,
    passives: skills.map((skill) => ({
      ref: skill.ref,
      name: skill.name,
      value: 10 + skill.modifier,
    })),
    spellcasting: spellcasting(sheet, proficiencyBonus),
  };
}

function savingThrows(character: Character, proficiencyBonus: number) {
  const rows = [];
  for (const ability of ABILITY_CODES) {
    const entry = character.abilities.find((row) => row.ability === ability);
    const modifier = abilityModifier(effectiveAbilityScore(character, ability));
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
      effectiveAbilityScore(sheet.character, entry.spellcastingAbility),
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
