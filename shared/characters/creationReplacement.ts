import type { ClassChoice, FeatChoice, FeatureDetail, SubclassChoice } from '../models/Character';

/** The class's features that the chosen subclass has not replaced by `level`.
 *  A subclass feature replaces once the class level has reached it. */
export function classFeaturesKept(
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
  level: number,
): FeatureDetail[] {
  const replaced = new Set<string>();
  for (const feature of subclass?.features ?? []) {
    if (feature.replaces === undefined) continue;
    if (feature.level !== null && feature.level > level) continue;
    replaced.add(feature.replaces);
  }
  return (classChoice.features ?? []).filter((feature) => !replaced.has(feature.ref));
}

/** The class's features less those the subclass replaces, then the subclass's own. */
export function visibleClassFeatures(
  classChoice: ClassChoice,
  subclass: SubclassChoice | null,
  level: number,
): FeatureDetail[] {
  return [...classFeaturesKept(classChoice, subclass, level), ...(subclass?.features ?? [])];
}

/** The refs of the features gained by `level`: those with no level of their own count. */
export function featureRefsReached(
  features: readonly FeatureDetail[],
  level: number,
): Set<string> {
  const reached = features.filter((feature) => feature.level === null || feature.level <= level);
  return new Set(reached.map((feature) => feature.ref));
}

/** Every group of a feat's feature prerequisites needs `choose` of its features held. */
export function featNeedsMet(feat: FeatChoice, held: ReadonlySet<string>): boolean {
  return (feat.featurePrereqs ?? []).every(
    (group) => group.from.filter((feature) => held.has(feature.ref)).length >= group.choose,
  );
}
