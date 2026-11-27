import type { AbilityCode } from '../models/ContentPack';
import type { CharacterClass, ClassChoice, MulticlassPrereq } from '../models/Character';

/** 2024 multiclassing. A character with more than one class must reach the
 *  primary-ability gate of every class it has, not only the new one. The rule
 *  is optional here because the creation screen can be told to ignore it. */

export function multiclassRequirementProblems(
  classes: readonly CharacterClass[],
  choices: readonly ClassChoice[],
  scores: Readonly<Record<AbilityCode, number>>,
  obeyRequirements: boolean,
): string[] {
  if (!obeyRequirements || classes.length < 2) return [];

  const problems: string[] = [];
  for (const entry of classes) {
    const choice = choices.find((candidate) => candidate.ref === entry.class);
    if (choice === undefined) continue;
    for (const prereq of choice.multiclassPrereqs) {
      if (meetsRequirement(prereq, scores)) continue;
      problems.push(
        `meet the ${choice.name} multiclass requirement: ${prereqText(prereq)}`,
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
export function prereqText(prereq: MulticlassPrereq): string {
  if (prereq.from.length === 1) {
    return `${prereq.from[0]} ${prereq.minScore}`;
  }
  if (prereq.choose === 1) {
    return `${prereq.from.join(' or ')} ${prereq.minScore}`;
  }
  return `${prereq.choose} of ${prereq.from.join(', ')} at ${prereq.minScore}`;
}

/** The whole gate for one class, for a hint under the class selector. */
export function classPrereqText(choice: ClassChoice): string {
  return choice.multiclassPrereqs.map(prereqText).join('; ');
}
