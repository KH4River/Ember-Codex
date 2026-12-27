import type { Character, FeatChoice } from '../models/Character';
import type { Ref } from '../models/ContentPack';

/** Every feat the character carries, whichever path put it there. */
export function ownedFeatRefs(character: Character): Set<Ref> {
  const feats = new Set<Ref>();
  for (const entry of character.originFeats) feats.add(entry.feat);
  for (const entry of character.epicBoons) feats.add(entry.feat);
  for (const entry of character.grantPicks) {
    if (entry.feat !== null) feats.add(entry.feat);
  }
  for (const entry of character.featureChoices) {
    if ('feat' in entry.payload) feats.add(entry.payload.feat);
  }
  return feats;
}

/** The feats whose text says they can be taken more than once. */
export function repeatableFeatRefs(feats: readonly FeatChoice[]): Set<Ref> {
  return new Set(feats.filter((feat) => feat.repeatable === true).map((feat) => feat.ref));
}

/** How many times the character took a feat. The pick that gave a species feat
 *  also writes its origin row, so the two count once. */
export function timesFeatTaken(character: Character, ref: Ref): number {
  const picks = character.featureChoices.filter(
    (entry) => 'feat' in entry.payload && entry.payload.feat === ref,
  );
  const origins = character.originFeats.filter(
    (entry) => entry.feat === ref && (entry.origin === 'background' || picks.length === 0),
  );
  const boons = character.epicBoons.filter((entry) => entry.feat === ref);
  const grants = character.grantPicks.filter((entry) => entry.feat === ref);
  return picks.length + origins.length + boons.length + grants.length;
}
