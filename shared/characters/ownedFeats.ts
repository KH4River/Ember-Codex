import type { Character } from '../models/Character';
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
