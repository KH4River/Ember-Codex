import type {
  BackgroundDetail,
  CharacterSkill,
  CharacterTool,
  ClassChoice,
  ContentChoice,
  ProficiencyPlan,
  SubclassChoice,
} from '../models/Character';

/** The grants and counted choices the creation step must obey. The view uses
 *  the plan to draw locked rows and limited pools; the importer uses the same
 *  plan to refuse a file that picks outside them. */

function dedupe(choices: readonly ContentChoice[]): ContentChoice[] {
  const seen = new Set<string>();
  const result: ContentChoice[] = [];
  for (const choice of choices) {
    if (seen.has(choice.ref)) continue;
    seen.add(choice.ref);
    result.push(choice);
  }
  return result;
}

function withoutGranted(
  choice: ClassChoice['skillChoice'],
  granted: readonly ContentChoice[],
): ClassChoice['skillChoice'] {
  if (choice === null) return null;
  const grantedRefs = new Set(granted.map((entry) => entry.ref));
  return {
    choose: choice.choose,
    from: choice.from.filter((entry) => !grantedRefs.has(entry.ref)),
  };
}

export function buildProficiencyPlan(
  background: BackgroundDetail | undefined,
  classChoice: ClassChoice | undefined,
  subclass: SubclassChoice | undefined,
): ProficiencyPlan {
  const grantedSkills = dedupe([
    ...(background?.skills ?? []),
    ...(classChoice?.skills ?? []),
    ...(subclass?.skills ?? []),
  ]);
  const grantedTools = dedupe([
    ...(background?.tools ?? []),
    ...(classChoice?.tools ?? []),
    ...(subclass?.tools ?? []),
  ]);

  return {
    grantedSkills,
    skillChoice: withoutGranted(classChoice?.skillChoice ?? null, grantedSkills),
    grantedTools,
    toolChoice: withoutGranted(classChoice?.toolChoice ?? null, grantedTools),
  };
}

interface Selected {
  skills: readonly CharacterSkill[];
  tools: readonly CharacterTool[];
}

function problemsFor(
  kind: 'skill' | 'tool',
  granted: readonly ContentChoice[],
  choice: ProficiencyPlan['skillChoice'],
  selected: readonly string[],
): string[] {
  const problems: string[] = [];
  const selectedSet = new Set(selected);
  const grantedRefs = new Set(granted.map((entry) => entry.ref));

  for (const entry of granted) {
    if (!selectedSet.has(entry.ref)) {
      problems.push(`the ${kind} "${entry.ref}" is granted but missing`);
    }
  }

  const chosen = selected.filter((ref) => !grantedRefs.has(ref));
  if (choice === null) {
    for (const ref of chosen) {
      problems.push(`"${ref}" is not granted by the chosen creation options`);
    }
    return problems;
  }

  const pool = new Set(choice.from.map((entry) => entry.ref));
  for (const ref of chosen) {
    if (!pool.has(ref)) {
      problems.push(`"${ref}" is not one of the class's ${kind} choices`);
    }
  }
  const inPool = chosen.filter((ref) => pool.has(ref));
  if (inPool.length !== choice.choose) {
    problems.push(
      `the class requires ${choice.choose} ${kind} choices, but the character has ${inPool.length}`,
    );
  }
  return problems;
}

/** Everything an import must refuse before BEGIN, in words a player can act
 *  on. The caller prefixes the character's name. */
export function proficiencyProblems(
  plan: ProficiencyPlan,
  selected: Selected,
): string[] {
  return [
    ...problemsFor(
      'skill',
      plan.grantedSkills,
      plan.skillChoice,
      selected.skills.map((entry) => entry.skill),
    ),
    ...problemsFor(
      'tool',
      plan.grantedTools,
      plan.toolChoice,
      selected.tools.map((entry) => entry.tool),
    ),
  ];
}

/** A new character gets all fixed grants and keeps only the choices that are
 *  still legal after a background or class change. */
export function syncProficiencies(
  plan: ProficiencyPlan,
  skills: readonly CharacterSkill[],
  tools: readonly CharacterTool[],
): { skills: CharacterSkill[]; tools: CharacterTool[] } {
  return {
    skills: syncOne(
      plan.grantedSkills,
      plan.skillChoice,
      skills.map((entry) => entry.skill),
    ).map((skill) => ({ skill, proficient: true })),
    tools: syncOne(
      plan.grantedTools,
      plan.toolChoice,
      tools.map((entry) => entry.tool),
    ).map((tool) => ({ tool, proficient: true })),
  };
}

function syncOne(
  granted: readonly ContentChoice[],
  choice: ProficiencyPlan['skillChoice'],
  selected: readonly string[],
): string[] {
  const grantedRefs = new Set(granted.map((entry) => entry.ref));
  const pool = new Set((choice?.from ?? []).map((entry) => entry.ref));
  const result = [...granted.map((entry) => entry.ref)];
  for (const ref of selected) {
    if (grantedRefs.has(ref)) continue;
    if (!pool.has(ref)) continue;
    if (result.includes(ref)) continue;
    result.push(ref);
  }
  return result;
}
