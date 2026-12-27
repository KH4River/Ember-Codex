import type { PackFeature } from '../models/ContentPack';
import { letterDistance, slugLetters } from './prose';
import { textDifference } from './sameText';
import { unknownShare } from './vocabulary';

/** A name this close to another of the same level is the same one, misread. */
const MISREAD_LETTERS = 2;

export interface TeamedFeatures {
  features: PackFeature[];
  /** Each feature the readings part on, with the words of both. */
  differing: string[];
  /** The names only the script read, and those only the model did. */
  once: string[];
  added: string[];
}

/** Two readings of the features of one class or subclass. */
export function teamFeatures(own: PackFeature[], seen: PackFeature[], knownWords: Set<string>): TeamedFeatures {
  const unmatched = new Set(seen);
  const pairs = new Map<PackFeature, PackFeature>();
  for (const isSame of [sameName, sameLevelAndText(knownWords)]) {
    for (const feature of own.filter((one) => !pairs.has(one))) {
      const other = [...unmatched].find((one) => one.level === feature.level && isSame(feature, one));
      if (other) {
        pairs.set(feature, other);
        unmatched.delete(other);
      }
    }
  }
  const teamed: TeamedFeatures = { features: [], differing: [], once: [], added: [] };
  for (const feature of own) {
    const other = pairs.get(feature);
    if (!other) {
      teamed.once.push(feature.name);
      teamed.features.push(feature);
      continue;
    }
    const { name, key } = clearerName(feature, other, knownWords);
    const parted = textDifference(feature.description, other.description, knownWords) ?? grantDifference(feature, other);
    if (parted) {
      teamed.differing.push(`${name}: "${parted.was}" / "${parted.now}"`);
    }
    teamed.features.push({ ...feature, name, key, description: cleaner(feature, other, parted !== null, knownWords) });
  }
  for (const feature of unmatched) {
    teamed.added.push(feature.name);
    const after = teamed.features.findIndex((one) => one.level! > feature.level!);
    if (after === -1) {
      teamed.features.push(feature);
    } else {
      teamed.features.splice(after, 0, feature);
    }
  }
  return teamed;
}

function sameName(own: PackFeature, seen: PackFeature): boolean {
  return letterDistance(slugLetters(own.name), slugLetters(seen.name)) <= MISREAD_LETTERS;
}

/** A name a scan ruined is known by its text. */
function sameLevelAndText(knownWords: Set<string>): (own: PackFeature, seen: PackFeature) => boolean {
  return (own, seen) => textDifference(own.description, seen.description, knownWords) === null;
}

/** The script's name, unless the model's has fewer unknown words or the same
 *  letters, better spaced. */
function clearerName(own: PackFeature, seen: PackFeature, knownWords: Set<string>): PackFeature {
  const unknown = (feature: PackFeature) => unknownShare(feature.name, knownWords);
  if (slugLetters(own.name) === slugLetters(seen.name) || unknown(seen) < unknown(own)) {
    return seen;
  }
  return own;
}

/** A reading this much shorter than the other lost part of the text. */
const CUT_SHORT = 0.8;

/** Texts that agree are taken from the model, whose letters are cleaner. Of
 *  two that differ, the whole one stands, or the one with fewer unknown words. */
function cleaner(own: PackFeature, seen: PackFeature, differ: boolean, knownWords: Set<string>): string {
  const share = (feature: PackFeature) => unknownShare(feature.description, knownWords);
  const isCutShort = (one: PackFeature, other: PackFeature) => one.description.length < other.description.length * CUT_SHORT;
  if (isCutShort(seen, own)) {
    return own.description;
  }
  if (isCutShort(own, seen)) {
    return seen.description;
  }
  if (differ && share(seen) >= share(own)) {
    return own.description;
  }
  return seen.description;
}

function grantDifference(own: PackFeature, seen: PackFeature): { was: string; now: string } | null {
  const written = ({ grantedSpells = [] }: PackFeature) =>
    grantedSpells.map(({ spell, grantLevel }) => `${grantLevel} ${spell}`);
  const [was, now] = [written(own), written(seen)];
  if (was.join() === now.join()) {
    return null;
  }
  return {
    was: was.filter((one) => !now.includes(one)).join(', '),
    now: now.filter((one) => !was.includes(one)).join(', '),
  };
}
