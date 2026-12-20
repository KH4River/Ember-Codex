import type { PackClass, PackFeature, PackFile, PackSubclass, Ref } from '../models/ContentPack';
import type { DatabasePort } from '../db/DatabasePort';
import type { MessageKey } from '../i18n/en';
import type { Translate } from './diagnostics';
import { parseReference, resolveReference } from './references';

/** What the rule needs to know about the class a subclass belongs to. A class
 *  this pack declares is known by key; one another pack declares, by row id. */
type SubclassClass =
  | { where: 'file'; key: string; name: string }
  | { where: 'database'; id: number | null; name: string };

/** The two ways a subclass feature can name a class feature. Only a
 *  replacement must be gained no earlier than its target. */
interface LinkRule {
  itself: MessageKey;
  wrongClass: MessageKey;
  notSubclass: MessageKey;
  timed: boolean;
}

const REPLACES: LinkRule = {
  itself: 'pack.replaces.itself',
  wrongClass: 'pack.replaces.wrongClass',
  notSubclass: 'pack.replaces.notSubclass',
  timed: true,
};

const EXPANDS: LinkRule = {
  itself: 'pack.expands.itself',
  wrongClass: 'pack.expands.wrongClass',
  notSubclass: 'pack.expands.notSubclass',
  timed: false,
};

/** Where a feature this pack declares sits: its class, and the level it is gained at. */
interface DeclaredClassFeature {
  classKey: string;
  level: number | null;
}

/**
 * The rules a `replaces` link and a `recommendedLevel` must keep. That the
 * target exists is the reference pass's job; this checks what a reference
 * cannot say: only a subclass feature replaces, the target belongs to the
 * subclass's own class, it is not gained after its replacement, and a
 * recommended level is a level.
 */
export async function replacementProblems(
  port: DatabasePort,
  file: PackFile,
  t: Translate,
): Promise<string[]> {
  const problems: string[] = [];
  const declared = declaredClassFeatures(file);
  problems.push(...featuresThatMayNotReplace(file, t));

  for (const [classIndex, classEntry] of (file.classes ?? []).entries()) {
    const owner: SubclassClass = { where: 'file', key: classEntry.key, name: classEntry.name };
    for (const [index, subclass] of (classEntry.subclasses ?? []).entries()) {
      const atPath = `classes[${classIndex}].subclasses[${index}]`;
      problems.push(...(await subclassProblems(port, file, subclass, owner, atPath, declared, t)));
    }
  }
  for (const [index, subclass] of (file.subclasses ?? []).entries()) {
    const owner = await ownerOfDetached(port, file, subclass.class);
    const atPath = `subclasses[${index}]`;
    problems.push(...(await subclassProblems(port, file, subclass, owner, atPath, declared, t)));
  }
  for (const [index, extension] of (file.subclassFeatures ?? []).entries()) {
    const owner = await ownerOfInstalledSubclass(port, extension.subclass);
    const atPath = `subclassFeatures[${index}]`;
    const links = { features: extension.features };
    problems.push(...(await subclassProblems(port, file, links, owner, atPath, declared, t)));
  }
  return problems;
}

function declaredClassFeatures(file: PackFile): Map<string, DeclaredClassFeature> {
  const declared = new Map<string, DeclaredClassFeature>();
  for (const classEntry of file.classes ?? []) {
    for (const feature of classEntry.features ?? []) {
      declared.set(feature.key, { classKey: classEntry.key, level: feature.level });
    }
  }
  return declared;
}

/** A class, species, variant or background feature, or an option of any
 *  feature, that names a replacement. Only a subclass feature may. */
function featuresThatMayNotReplace(file: PackFile, t: Translate): string[] {
  const problems: string[] = [];
  const check = (
    features: readonly PackFeature[] | undefined,
    atPath: string,
    mayReplace: boolean,
  ): void => {
    for (const [index, feature] of (features ?? []).entries()) {
      const featurePath = `${atPath}[${index}]`;
      if (feature.replaces !== undefined && !mayReplace) {
        problems.push(
          t({ key: REPLACES.notSubclass, values: { path: featurePath, key: feature.key } }),
        );
      }
      if (feature.expands !== undefined && !mayReplace) {
        problems.push(
          t({ key: EXPANDS.notSubclass, values: { path: featurePath, key: feature.key } }),
        );
      }
      check(feature.options, `${featurePath}.options`, false);
    }
  };
  for (const [index, classEntry] of (file.classes ?? []).entries()) {
    check(classEntry.features, `classes[${index}].features`, false);
    for (const [subIndex, subclass] of (classEntry.subclasses ?? []).entries()) {
      check(subclass.features, `classes[${index}].subclasses[${subIndex}].features`, true);
    }
  }
  for (const [index, subclass] of (file.subclasses ?? []).entries()) {
    check(subclass.features, `subclasses[${index}].features`, true);
  }
  for (const [index, extension] of (file.subclassFeatures ?? []).entries()) {
    check(extension.features, `subclassFeatures[${index}].features`, true);
  }
  for (const [index, species] of (file.species ?? []).entries()) {
    check(species.features, `species[${index}].features`, false);
    for (const [variantIndex, variant] of (species.variants ?? []).entries()) {
      check(variant.features, `species[${index}].variants[${variantIndex}].features`, false);
    }
  }
  for (const [index, background] of (file.backgrounds ?? []).entries()) {
    check(background.features, `backgrounds[${index}].features`, false);
  }
  return problems;
}

/** The class a top-level subclass names, as a class this pack declares or a
 *  row another pack installed. */
async function ownerOfDetached(
  port: DatabasePort,
  file: PackFile,
  classRef: string,
): Promise<SubclassClass> {
  const { source, key } = parseReference(classRef);
  const declaredHere = (file.classes ?? []).find((entry) => entry.key === key);
  if (declaredHere !== undefined && (source === null || source === file.source.key)) {
    return { where: 'file', key, name: declaredHere.name };
  }
  const found = await resolveReference(port, 'class', classRef, null);
  if (found.found) return { where: 'database', id: found.id, name: classRef };
  return { where: 'database', id: null, name: classRef };
}

/** The class of an installed subclass another pack declares. */
async function ownerOfInstalledSubclass(
  port: DatabasePort,
  subclassRef: string,
): Promise<SubclassClass> {
  const found = await resolveReference(port, 'subclass', subclassRef, null);
  if (!found.found) return { where: 'database', id: null, name: subclassRef };
  const row = await port.get<{ class_id: number; source_slug: string; class_slug: string }>(
    `SELECT c.id AS class_id, cs.slug AS source_slug, c.slug AS class_slug
       FROM subclass s
       JOIN class c ON c.id = s.class_id
       JOIN source cs ON cs.id = c.source_id
      WHERE s.id = ?`,
    [found.id],
  );
  return {
    where: 'database',
    id: row!.class_id,
    name: `${row!.source_slug}/${row!.class_slug}`,
  };
}

/** What the replacement rules read of a subclass: the features it declares and,
 *  for a subclass this pack declares, the level it is recommended at. */
type SubclassLinks = Pick<PackSubclass, 'features' | 'recommendedLevel'>;

async function subclassProblems(
  port: DatabasePort,
  file: PackFile,
  subclass: SubclassLinks,
  owner: SubclassClass,
  atPath: string,
  declared: ReadonlyMap<string, DeclaredClassFeature>,
  t: Translate,
): Promise<string[]> {
  const problems: string[] = [];
  const level = subclass.recommendedLevel;
  if (level !== undefined && !(Number.isInteger(level) && level >= 1 && level <= 20)) {
    problems.push(t({ key: 'pack.recommendedLevel.range', values: { path: atPath } }));
  }
  for (const [index, feature] of (subclass.features ?? []).entries()) {
    const featurePath = `${atPath}.features[${index}]`;
    const links: [Ref | undefined, LinkRule][] = [
      [feature.replaces, REPLACES],
      [feature.expands, EXPANDS],
    ];
    for (const [target, rule] of links) {
      if (target === undefined) continue;
      const problem = await linkProblem(port, file, feature, target, rule, owner, declared, featurePath, t);
      if (problem !== undefined) problems.push(problem);
    }
  }
  return problems;
}

async function linkProblem(
  port: DatabasePort,
  file: PackFile,
  feature: PackFeature,
  target: Ref,
  rule: LinkRule,
  owner: SubclassClass,
  declared: ReadonlyMap<string, DeclaredClassFeature>,
  atPath: string,
  t: Translate,
): Promise<string | undefined> {
  const { source, key } = parseReference(target);
  const values = { path: atPath, key: feature.key, value: target, class: owner.name };
  const inThisFile = source === null || source === file.source.key;

  if (inThisFile && key === feature.key) {
    return t({ key: rule.itself, values });
  }
  if (inThisFile) {
    const found = declared.get(key);
    if (found === undefined) {
      return notClassFeature(file, key, rule, values, t);
    }
    return placement(found.classKey, found.level, feature, rule, owner, values, t);
  }
  const row = await port.get<{
    level: number | null;
    class_id: number | null;
  }>(
    `SELECT f.level, f.class_id
       FROM feature f JOIN source s ON s.id = f.source_id
      WHERE s.slug = ? AND f.slug = ?`,
    [source, key],
  );
  if (row === undefined) return undefined;
  if (owner.where === 'database' && owner.id !== null && owner.id === row.class_id) {
    return levelProblem(row.level, feature.level, rule, values, t);
  }
  return t({ key: rule.wrongClass, values });
}

/** A target this file declares, but not as a class feature, belongs to no class. */
function notClassFeature(
  file: PackFile,
  key: string,
  rule: LinkRule,
  values: Record<string, string>,
  t: Translate,
): string | undefined {
  if (!featureKeysOutsideClasses(file).has(key)) return undefined;
  return t({ key: rule.wrongClass, values });
}

function featureKeysOutsideClasses(file: PackFile): Set<string> {
  const keys = new Set<string>();
  const add = (features: readonly PackFeature[] | undefined): void => {
    for (const feature of features ?? []) keys.add(feature.key);
  };
  for (const classEntry of file.classes ?? []) {
    for (const subclass of classEntry.subclasses ?? []) add(subclass.features);
  }
  for (const subclass of file.subclasses ?? []) add(subclass.features);
  for (const species of file.species ?? []) {
    add(species.features);
    for (const variant of species.variants ?? []) add(variant.features);
  }
  for (const background of file.backgrounds ?? []) add(background.features);
  return keys;
}

function placement(
  targetClassKey: string,
  targetLevel: number | null,
  feature: PackFeature,
  rule: LinkRule,
  owner: SubclassClass,
  values: Record<string, string>,
  t: Translate,
): string | undefined {
  if (owner.where !== 'file' || owner.key !== targetClassKey) {
    return t({ key: rule.wrongClass, values });
  }
  return levelProblem(targetLevel, feature.level, rule, values, t);
}

function levelProblem(
  targetLevel: number | null,
  level: number | null,
  rule: LinkRule,
  values: Record<string, string>,
  t: Translate,
): string | undefined {
  if (!rule.timed) return undefined;
  if (targetLevel === null || level === null || targetLevel <= level) return undefined;
  return t({
    key: 'pack.replaces.later',
    values: { ...values, target: String(targetLevel), level: String(level) },
  });
}
