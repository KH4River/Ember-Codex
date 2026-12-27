import type {
  Character,
  CharacterHp,
  ClassChoice,
  FeatChoice,
  FeatureDetail,
  ItemDetail,
} from '../models/Character';
import type { Ref } from '../models/ContentPack';
import type { CreationSources } from './creationSources';
import { speciesFeatures } from './creationPools';
import { ownedFeatRefs } from './ownedFeats';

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

/** What the feats a character holds and the items it has equipped add to the
 *  maximum for each character level. */
export function ownedHpPerLevel(
  feats: readonly FeatChoice[],
  featRefs: ReadonlySet<Ref>,
  items: readonly ItemDetail[],
  equipped: ReadonlySet<Ref>,
): number {
  let perLevel = 0;
  for (const feat of feats) {
    if (featRefs.has(feat.ref)) perLevel += feat.hpPerLevel ?? 0;
  }
  for (const item of items) {
    if (equipped.has(item.ref)) perLevel += item.hpPerLevel ?? 0;
  }
  return perLevel;
}

/** The equipped items of a character, by ref. */
export function equippedRefs(character: Character): Set<Ref> {
  return new Set(character.items.filter((entry) => entry.equipped).map((entry) => entry.item));
}

/** The part of the hit point maximum the character's species, class and
 *  subclass features give: species traits count every character level, class
 *  and subclass traits the levels of that class. `ownedPerLevel` is what its
 *  feats and equipped items add for each character level. */
export function characterHpBonus(
  character: Character,
  speciesFeatures: readonly FeatureDetail[],
  classChoices: readonly ClassChoice[],
  ownedPerLevel = 0,
): number {
  const totalLevel = character.classes.reduce((sum, entry) => sum + entry.level, 0);
  let bonus = featuresHpBonus(speciesFeatures, totalLevel) + hpBonusFor(ownedPerLevel, totalLevel);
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
  const perLevel = ownedHpPerLevel(
    sources.content.feats ?? [],
    ownedFeatRefs(character),
    sources.content.items,
    equippedRefs(character),
  );
  return characterHpBonus(
    character,
    speciesFeatures(sources, character),
    sources.classes,
    perLevel,
  );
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
