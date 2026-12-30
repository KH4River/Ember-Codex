import type { Character, CharacterCreationRules } from '../models/Character';
import type { Translate } from '../packs/diagnostics';
import { levelForXp, xpMinimumForLevel, xpToNextLevel } from './experience';

export function initialRules(): CharacterCreationRules {
  return {
    levelingType: 'xp',
    hpType: 'fixed',
    ignoreCoinWeight: true,
    obeyMulticlassRequirements: false,
    abilityMethod: 'manual',
    strictRules: false,
    allowCustomEquipment: false,
  };
}

/** The rules screen carries the levelling choice; the character stores it as
 *  an XP total, with NULL meaning milestone. */
export function withRules(character: Character, rules: CharacterCreationRules): Character {
  return {
    ...character,
    rules: {
      ...character.rules,
      hpType: rules.hpType,
      hpRollL1: rules.hpRollL1 ?? null,
      ignoreCoinWeight: rules.ignoreCoinWeight,
      obeyMulticlassRequirements: rules.obeyMulticlassRequirements,
      abilityMethod: rules.abilityMethod,
      strictRules: rules.strictRules,
      allowCustomEquipment: rules.allowCustomEquipment,
      armourClassOverride: rules.armourClassOverride ?? null,
      speedOverride: rules.speedOverride ?? null,
    },
    experiencePoints: experienceUnder(rules, character),
  };
}

/** The XP total the character has under the rules: none for milestone. */
export function experienceUnder(
  rules: CharacterCreationRules,
  character: Character,
): number | null {
  if (rules.levelingType === 'milestone') return null;
  return rules.experiencePoints ?? character.experiencePoints ?? startingXp(character);
}

/** A character joining XP levelling starts at the minimum of its level. */
function startingXp(character: Character): number {
  const level = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  return xpMinimumForLevel(level);
}

export function rulesOf(character: Character): CharacterCreationRules {
  let levelingType: CharacterCreationRules['levelingType'] = 'xp';
  if (character.experiencePoints === null) levelingType = 'milestone';
  return {
    levelingType,
    hpType: character.rules.hpType,
    hpRollL1: character.rules.hpRollL1 ?? undefined,
    ignoreCoinWeight: character.rules.ignoreCoinWeight,
    obeyMulticlassRequirements: character.rules.obeyMulticlassRequirements,
    abilityMethod: character.rules.abilityMethod,
    strictRules: character.rules.strictRules,
    allowCustomEquipment: character.rules.allowCustomEquipment,
    experiencePoints: character.experiencePoints ?? undefined,
    armourClassOverride: character.rules.armourClassOverride ?? undefined,
    speedOverride: character.rules.speedOverride ?? undefined,
  };
}

/** An empty field clears the override (undefined), so the sheet goes back to
 *  its own derivation; null means the entry is ignored. */
export function parseOverride(text: string): number | undefined | null {
  if (text.trim() === '') return undefined;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

/** The XP field: empty means 0, invalid input is ignored (null). */
export function parseExperience(text: string): number | null {
  if (text.trim() === '') return 0;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0) return null;
  return Math.floor(number);
}

/** The level an XP total reaches, and what is left for the next one. */
export function experienceImplied(xp: number, t: Translate): string {
  const level = levelForXp(xp);
  const implied = t({ key: 'creation.rules.xpImplies', values: { level } });
  const missing = xpToNextLevel(xp, level);
  if (missing === null) return implied;
  return `${implied} ${t({ key: 'sheet.xpToNext', values: { xp: missing, level: level + 1 } })}`;
}
