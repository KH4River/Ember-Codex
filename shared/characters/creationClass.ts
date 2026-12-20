import type { ClassChoice, FeatureDetail, SubclassChoice } from '../models/Character';

export interface ClassRowView {
  subclasses: SubclassChoice[];
  /** When the chosen class opens its subclass, while it is not open yet. */
  unlockLevel: number | null;
}

export function classRowView(
  classes: readonly ClassChoice[],
  selected: string | null,
  level: number
): ClassRowView {
  const all = classes.find((entry) => entry.ref === selected)?.subclasses ?? [];
  const subclasses = all.filter((entry) => entry.unlockLevel <= level);
  let unlockLevel: number | null = null;
  if (all.length > 0 && subclasses.length === 0) {
    unlockLevel = Math.min(...all.map((entry) => entry.unlockLevel));
  }
  return { subclasses, unlockLevel };
}

/** The feature whose text is shown: the one being read while the class still
 *  has it, else the first. */
export function keptFeature(
  features: readonly FeatureDetail[],
  previous: string | undefined
): string {
  if (previous !== undefined && features.some((feature) => feature.ref === previous)) {
    return previous;
  }
  return features[0]?.ref ?? '';
}

/** A whole level from 1 to 20, or null. */
export function readClassLevel(value: string): number | null {
  const level = Number(value);
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return level;
}
