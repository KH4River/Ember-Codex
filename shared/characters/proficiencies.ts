import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type {
  BackgroundDetail,
  CharacterSkill,
  CharacterTool,
  ClassChoice,
  ContentChoice,
  ProficiencyChoice,
  ProficiencyPlan,
  SubclassChoice,
} from '../models/Character';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** The grants and counted choices the creation step must obey. The view uses
 *  the plan to draw locked rows and limited pools; the importer uses the same
 *  plan to refuse a file that picks outside them. */

/** Skills and tools a feature choice already owns. They are projections of
 *  `character_feature_choice`, so the class pool neither grants nor validates
 *  them: the owning choice is their only editor, and it checks its own pool. */
export interface OwnedProficiencies {
  skills: readonly string[];
  tools: readonly string[];
}

const NO_OWNED: OwnedProficiencies = { skills: [], tools: [] };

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
  return buildProficiencyPlanFor(
    background,
    classChoice === undefined ? [] : [classChoice],
    subclass === undefined ? [] : [subclass],
  );
}

/** Every class contributes its fixed grants and its own counted pool. The
 *  counts add up because the player must make each class's choice. */
export function buildProficiencyPlanFor(
  background: BackgroundDetail | undefined,
  classChoices: readonly ClassChoice[],
  subclasses: readonly SubclassChoice[],
): ProficiencyPlan {
  const grantedSkills = dedupe([
    ...(background?.skills ?? []),
    ...classChoices.flatMap((choice) => choice.skills),
    ...subclasses.flatMap((choice) => choice.skills),
  ]);
  const grantedTools = dedupe([
    ...(background?.tools ?? []),
    ...classChoices.flatMap((choice) => choice.tools),
    ...subclasses.flatMap((choice) => choice.tools),
  ]);
  const toolChoices = classChoices.map((choice) => choice.toolChoice);
  if (background?.toolChoice !== undefined && background.toolChoice !== null) {
    toolChoices.push(background.toolChoice);
  }
  const armourTypes = uniqueValues([
    ...classChoices.flatMap((choice) => choice.armourTypes),
    ...subclasses.flatMap((choice) => choice.armourTypes ?? []),
    ...classChoices.flatMap((choice) =>
      (choice.features ?? []).flatMap((feature) => feature.armourTypes ?? []),
    ),
    ...subclasses.flatMap((choice) =>
      (choice.features ?? []).flatMap((feature) => feature.armourTypes ?? []),
    ),
  ]);
  const weaponCategories = uniqueValues([
    ...classChoices.flatMap((choice) => choice.weaponCategories),
    ...classChoices.flatMap((choice) =>
      (choice.features ?? []).flatMap((feature) => feature.weaponCategories ?? []),
    ),
  ]);

  return {
    grantedSkills,
    skillChoice: combineChoices(classChoices.map((choice) => choice.skillChoice), grantedSkills),
    grantedTools,
    toolChoice: combineChoices(toolChoices, grantedTools),
    armourTypes,
    weaponCategories,
  };
}

function uniqueValues<T>(values: readonly T[]): T[] {
  return values.filter((value, index) => values.indexOf(value) === index);
}

function combineChoices(
  choices: readonly (ProficiencyChoice | null)[],
  granted: readonly ContentChoice[],
): ProficiencyChoice | null {
  const present = choices.filter((choice): choice is ProficiencyChoice => choice !== null);
  if (present.length === 0) return null;
  return withoutGranted(
    {
      choose: present.reduce((sum, choice) => sum + choice.choose, 0),
      from: dedupe(present.flatMap((choice) => choice.from)),
    },
    granted,
  );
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
  owned: readonly string[],
  t: Translate,
): string[] {
  const problems: string[] = [];
  const selectedSet = new Set(selected);
  const grantedRefs = new Set(granted.map((entry) => entry.ref));
  const ownedRefs = new Set(owned);

  for (const entry of granted) {
    if (!selectedSet.has(entry.ref)) {
      problems.push(
        t({
          key: 'problem.proficiency.grantedMissing',
          values: { kind, ref: entry.ref },
        }),
      );
    }
  }

  const chosen = selected.filter((ref) => !grantedRefs.has(ref));
  if (choice === null) {
    for (const ref of chosen) {
      if (ownedRefs.has(ref)) continue;
      problems.push(
        t({ key: 'problem.proficiency.notGranted', values: { ref } }),
      );
    }
    return problems;
  }

  const pool = new Set(choice.from.map((entry) => entry.ref));
  for (const ref of chosen) {
    if (!pool.has(ref) && !ownedRefs.has(ref)) {
      problems.push(
        t({
          key: 'problem.proficiency.notInChoices',
          values: { ref, kind },
        }),
      );
    }
  }
  const inPool = chosen.filter((ref) => pool.has(ref));
  if (inPool.length !== choice.choose) {
    problems.push(
      t({
        key: 'problem.proficiency.count',
        values: {
          required: choice.choose,
          kind,
          word: choicesWord(choice.choose, t),
          actual: inPool.length,
        },
      }),
    );
  }
  return problems;
}

function choicesWord(count: number, t: Translate): string {
  if (count === 1) return t({ key: 'problem.word.choice' });
  return t({ key: 'problem.word.choices' });
}

/** Everything an import must refuse before BEGIN, in words a player can act
 *  on. The caller prefixes the character's name. */
export function proficiencyProblems(
  plan: ProficiencyPlan,
  selected: Selected,
  owned: OwnedProficiencies = NO_OWNED,
  t: Translate = defaultTranslate,
): string[] {
  return [
    ...problemsFor(
      'skill',
      plan.grantedSkills,
      plan.skillChoice,
      selected.skills.map((entry) => entry.skill),
      owned.skills,
      t,
    ),
    ...problemsFor(
      'tool',
      plan.grantedTools,
      plan.toolChoice,
      selected.tools.map((entry) => entry.tool),
      owned.tools,
      t,
    ),
  ];
}

/** A new character gets all fixed grants and keeps only the choices that are
 *  still legal after a background or class change. */
export function syncProficiencies(
  plan: ProficiencyPlan,
  skills: readonly CharacterSkill[],
  tools: readonly CharacterTool[],
  owned: OwnedProficiencies = NO_OWNED,
): { skills: CharacterSkill[]; tools: CharacterTool[] } {
  const expertise = new Set(
    skills.filter((entry) => entry.expertise).map((entry) => entry.skill),
  );
  return {
    skills: syncOne(
      plan.grantedSkills,
      plan.skillChoice,
      skills.map((entry) => entry.skill),
      owned.skills,
    ).map((skill) => ({
      skill,
      proficient: true,
      expertise: expertise.has(skill),
    })),
    tools: syncOne(
      plan.grantedTools,
      plan.toolChoice,
      tools.map((entry) => entry.tool),
      owned.tools,
    ).map((tool) => ({ tool, proficient: true })),
  };
}

function syncOne(
  granted: readonly ContentChoice[],
  choice: ProficiencyPlan['skillChoice'],
  selected: readonly string[],
  owned: readonly string[],
): string[] {
  const grantedRefs = new Set(granted.map((entry) => entry.ref));
  const ownedRefs = new Set(owned);
  const pool = new Set((choice?.from ?? []).map((entry) => entry.ref));
  const result = [...granted.map((entry) => entry.ref)];
  for (const ref of selected) {
    if (grantedRefs.has(ref)) continue;
    if (!pool.has(ref) && !ownedRefs.has(ref)) continue;
    if (result.includes(ref)) continue;
    result.push(ref);
  }
  return result;
}
