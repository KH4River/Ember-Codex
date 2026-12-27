import type { PackClass, PackFeature, PackSubclass } from '../models/ContentPack';
import type { DraftClass } from './types';

export interface Score { right: number; compared: number; wrong: string[] }
export interface ClassComparison {
  matched: number;
  unmatched: string[];
  fields: Record<string, Score>;
  features: { found: number; missed: string[]; added: string[] };
  subclasses: { found: number; missed: string[] };
  descriptions: Score;
}

const FIELDS = [
  'hitDie', 'spellcastingAbility', 'castingProgression', 'savingThrows', 'skillChoice', 'armourTypes',
  'weaponCategories', 'cantripCounts', 'preparedCounts', 'spellSlots', 'grants', 'startingEquipment',
] as const satisfies readonly (keyof PackClass)[];

export function compareClasses(drafts: DraftClass[], known: PackClass[]): ClassComparison {
  const report: ClassComparison = {
    matched: 0,
    unmatched: [],
    fields: {},
    features: { found: 0, missed: [], added: [] },
    subclasses: { found: 0, missed: [] },
    descriptions: { right: 0, compared: 0, wrong: [] },
  };
  for (const expected of known) {
    const draft = drafts.find((candidate) => letters(candidate.class.name) === letters(expected.name));
    if (!draft) {
      report.unmatched.push(expected.key);
      continue;
    }
    report.matched++;
    scoreFields(report, draft.class, expected);
    scoreFeatures(report, expected.key, draft.class.features ?? [], expected.features ?? []);
    scoreSubclasses(report, draft.class.subclasses ?? [], expected.subclasses ?? []);
  }
  return report;
}

function scoreFields(report: ClassComparison, drafted: DraftClass['class'], expected: PackClass): void {
  for (const field of FIELDS) {
    const wanted = expected[field];
    if (wanted === undefined || (Array.isArray(wanted) && wanted.length === 0)) {
      continue;
    }
    const score = report.fields[field] ??= { right: 0, compared: 0, wrong: [] };
    add(score, expected.key, canonical(drafted[field]) === canonical(wanted));
  }
}

function add(score: Score, key: string, right: boolean): void {
  score.compared++;
  if (right) {
    score.right++;
  } else {
    score.wrong.push(key);
  }
}

/** One text for a value, whatever the order of its lists and keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).sort().join()}]`;
  }
  if (value && typeof value === 'object') {
    return canonical(Object.entries(value).map(([key, item]) => `${key}:${canonical(item)}`));
  }
  return String(value).replace(/^srd-5\.2\.1\//, '');
}

function scoreSubclasses(report: ClassComparison, drafted: PackSubclass[], expected: PackSubclass[]): void {
  for (const subclass of expected) {
    const found = drafted.find((candidate) => letters(candidate.name) === letters(subclass.name));
    if (found) {
      report.subclasses.found++;
    } else {
      report.subclasses.missed.push(subclass.key);
    }
    scoreFeatures(report, subclass.key, found?.features ?? [], subclass.features ?? []);
  }
}

function scoreFeatures(report: ClassComparison, owner: string, drafted: PackFeature[], expected: PackFeature[]): void {
  const id = (feature: PackFeature) => `${feature.level} ${letters(feature.name)}`;
  const byId = new Map(drafted.map((feature) => [id(feature), feature]));
  for (const feature of expected) {
    const found = byId.get(id(feature));
    if (!found) {
      report.features.missed.push(`${owner}: ${feature.level} ${feature.name}`);
      continue;
    }
    byId.delete(id(feature));
    report.features.found++;
    add(report.descriptions, found.key, text(found.description) === text(feature.description));
  }
  report.features.added.push(...[...byId.values()].map((f) => `${owner}: ${f.level} ${f.name}`));
}

function letters(name: string): string {
  return name.toLowerCase().replace(/\P{L}/gu, '');
}

function text(description: string): string {
  return description.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}
