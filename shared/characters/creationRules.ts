import type { Character, CharacterCreationRules } from '../models/Character';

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
  let experiencePoints: number | null = null;
  if (rules.levelingType === 'xp') experiencePoints = character.experiencePoints ?? 0;
  return {
    ...character,
    rules: {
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
    experiencePoints,
  };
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
