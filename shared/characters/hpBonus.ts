import type { Character, CharacterHp, ClassChoice, FeatureDetail } from '../models/Character';
import type { CreationSources } from './creationSources';
import { speciesFeatures } from './creationPools';

/** What one effect adds to the hit point maximum: its amount for each level of
 *  its owner. The sheet, character creation and level up all use this. */
export function hpBonusFor(perLevel: number, ownerLevel: number): number {
  return perLevel * ownerLevel;
}

/** The bonus of the features an owner of this level has reached. */
function featuresHpBonus(features: readonly FeatureDetail[], ownerLevel: number): number {
  let bonus = 0;
  for (const feature of features) {
    if (feature.level !== null && feature.level > ownerLevel) continue;
    bonus += hpBonusFor(feature.hpPerLevel ?? 0, ownerLevel);
  }
  return bonus;
}

/** The hit point maximum with what its features give, and how much of it that
 *  is, as the character stores them. */
export function hpWithBonus(
  base: number,
  bonus: number,
  temp: number,
): CharacterHp {
  const max = base + bonus;
  if (bonus === 0) return { max, current: max, temp };
  return { max, current: max, temp, maxBonus: bonus };
}

/** The part of the hit point maximum the character's species, class and
 *  subclass features give: species traits count every character level, class
 *  and subclass traits the levels of that class. */
export function characterHpBonus(
  character: Character,
  speciesFeatures: readonly FeatureDetail[],
  classChoices: readonly ClassChoice[],
): number {
  const totalLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  let bonus = featuresHpBonus(speciesFeatures, totalLevel);
  for (const entry of character.classes) {
    const choice = classChoices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    bonus += featuresHpBonus(choice.features, entry.level);
    const subclass = choice.subclasses.find((candidate) => candidate.ref === entry.subclass);
    bonus += featuresHpBonus(subclass?.features ?? [], entry.level);
  }
  return bonus;
}

/** The same bonus for a character being built. */
export function creationHpBonus(sources: CreationSources, character: Character): number {
  return characterHpBonus(character, speciesFeatures(sources, character), sources.classes);
}

/** The hit points after a level: the maximum and the current points both grow
 *  by the level's hit points and by what its features add. */
export function grownHp(hp: CharacterHp, gain: number, bonusGain: number): CharacterHp {
  const total = gain + bonusGain;
  const grown = { max: hp.max + total, current: hp.current + total, temp: hp.temp };
  const maxBonus = (hp.maxBonus ?? 0) + bonusGain;
  if (maxBonus === 0) return grown;
  return { ...grown, maxBonus };
}
