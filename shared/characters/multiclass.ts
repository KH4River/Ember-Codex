import { EN } from '../i18n/en';
import type { MessageKey } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { AbilityCode, CastingProgression } from '../models/ContentPack';
import type { CharacterClass, ClassChoice, MulticlassPrereq } from '../models/Character';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

const ABILITY_KEYS: Record<AbilityCode, MessageKey> = {
  STR: 'ability.short.STR',
  DEX: 'ability.short.DEX',
  CON: 'ability.short.CON',
  INT: 'ability.short.INT',
  WIS: 'ability.short.WIS',
  CHA: 'ability.short.CHA',
};

/** 2024 multiclassing. A character with more than one class must reach the
 *  primary-ability gate of every class it has, not only the new one. The rule
 *  is optional here because the creation screen can be told to ignore it. */

export function multiclassRequirementProblems(
  classes: readonly CharacterClass[],
  choices: readonly ClassChoice[],
  scores: Readonly<Record<AbilityCode, number>>,
  obeyRequirements: boolean,
  t: Translate = defaultTranslate,
): string[] {
  if (!obeyRequirements || classes.length < 2) return [];

  const problems: string[] = [];
  for (const entry of classes) {
    const choice = choices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    for (const prereq of choice.multiclassPrereqs) {
      if (meetsRequirement(prereq, scores)) continue;
      problems.push(
        t({
          key: 'problem.multiclass.requirement',
          values: { class: choice.name, requirement: prereqText(prereq, t) },
        }),
      );
    }
  }
  return problems;
}

function meetsRequirement(
  prereq: MulticlassPrereq,
  scores: Readonly<Record<AbilityCode, number>>,
): boolean {
  const reached = prereq.from.filter(
    (ability) => (scores[ability] ?? 0) >= prereq.minScore,
  ).length;
  return reached >= prereq.choose;
}

/** "STR or DEX 13", "2 of STR, DEX, CON at 13". */
export function prereqText(
  prereq: MulticlassPrereq,
  t: Translate = defaultTranslate,
): string {
  const abilities = prereq.from.map((ability) => t({ key: ABILITY_KEYS[ability] }));
  if (prereq.from.length === 1) {
    return t({
      key: 'multiclass.prereq.one',
      values: { ability: abilities[0], min: prereq.minScore },
    });
  }
  if (prereq.choose === 1) {
    const [first, second] = abilities;
    if (abilities.length === 2 && first !== undefined && second !== undefined) {
      return t({
        key: 'multiclass.prereq.or',
        values: { first, second, min: prereq.minScore },
      });
    }
    return t({
      key: 'multiclass.prereq.oneOf',
      values: { abilities: abilities.join(', '), min: prereq.minScore },
    });
  }
  return t({
    key: 'multiclass.prereq.of',
    values: {
      count: prereq.choose,
      abilities: abilities.join(', '),
      min: prereq.minScore,
    },
  });
}

/** The whole gate for one class, for a hint under the class selector. */
export function classPrereqText(
  choice: ClassChoice,
  t: Translate = defaultTranslate,
): string {
  return choice.multiclassPrereqs.map((prereq) => prereqText(prereq, t)).join('; ');
}

export interface CasterLevelEntry {
  level: number;
  progression: CastingProgression;
}

/** The summed caster level. Pact Magic contributes zero and keeps its own
 *  pool; a third-caster subclass contributes one third of its level. */
export function casterLevel(entries: readonly CasterLevelEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    if (entry.progression === 'full') total += entry.level;
    if (entry.progression === 'half') total += Math.floor(entry.level / 2);
    if (entry.progression === 'third') total += Math.floor(entry.level / 3);
  }
  return Math.min(20, total);
}

/** A class with one casting class uses its own table; this combined table is
 *  for two or more. `slots[level]` holds the count per slot level. */
export function combinedSlots(
  casterLevelValue: number,
  table: ReadonlyMap<number, ReadonlyMap<number, number>>,
): Map<number, number> {
  return new Map(table.get(casterLevelValue) ?? new Map());
}

/** The Warlock's own Pact Magic table, a separate pool. */
export function pactSlots(
  warlockLevel: number,
  table: ReadonlyMap<number, ReadonlyMap<number, number>>,
): Map<number, number> {
  return new Map(table.get(warlockLevel) ?? new Map());
}

/** The highest slot either pool offers. */
export function maxSpellLevel(
  pools: readonly ReadonlyMap<number, number>[],
): number {
  let highest = 0;
  for (const pool of pools) {
    for (const [slotLevel, count] of pool) {
      if (count > 0) highest = Math.max(highest, slotLevel);
    }
  }
  return highest;
}
