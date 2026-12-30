import type {
  Character,
  ContentChoice,
  ProficiencyChoice,
  ProficiencyPlan,
} from '../models/Character';
import { skillGroup, toolGroup, type ProficiencyGroup } from './creationDetails';
import { ownedProficiencies } from './creationPools';
import {
  backgroundDetail,
  chosenSubclasses,
  classChoiceFor,
  proficiencyPlanFor,
  type CreationSources,
  type Translate,
} from './creationSources';
import { buildProficiencyPlanFor } from './proficiencies';

/** The step a proficiency is asked on: the class's own choices stay on the
 *  class step, and whatever the background opens is asked on the origin step,
 *  so picking a background never reopens a finished class step. */
export type ProficiencyStep = 'class' | 'origin';

export interface StepProficiencies {
  /** What a press on this step is checked against. */
  plan: ProficiencyPlan;
  skills: ProficiencyGroup;
  tools: ProficiencyGroup;
}

type Kind = 'skill' | 'tool';

/** The class and subclass choices as if there were no background. */
function classOnlyPlan(sources: CreationSources, character: Character): ProficiencyPlan {
  const classes = character.classes
    .map((entry) => classChoiceFor(sources, entry.class))
    .filter((choice) => choice !== undefined);
  return buildProficiencyPlanFor(undefined, classes, chosenSubclasses(sources, character));
}

function heldRefs(character: Character, kind: Kind): string[] {
  if (kind === 'skill') return character.skills.map((entry) => entry.skill);
  return character.tools.map((entry) => entry.tool);
}

function ownedRefs(sources: CreationSources, character: Character, kind: Kind): readonly string[] {
  const owned = ownedProficiencies(sources, character);
  if (kind === 'skill') return owned.skills;
  return owned.tools;
}

/** How many held refs sit in the choice's pool and no feature owns. */
function picked(
  choice: ProficiencyChoice,
  held: readonly string[],
  owned: readonly string[],
): number {
  const pool = new Set(choice.from.map((entry) => entry.ref));
  return held.filter((ref) => pool.has(ref) && !owned.includes(ref)).length;
}

function short(
  choice: ProficiencyChoice | null,
  held: readonly string[],
  owned: readonly string[],
): number {
  if (choice === null) return 0;
  return Math.max(0, choice.choose - picked(choice, held, owned));
}

/** Picks each step still waits for. A class-list proficiency the background
 *  already gives fills its class slot, and the replacement counts against the
 *  origin step. */
export function openStepPicks(
  sources: CreationSources,
  character: Character,
  kind: Kind,
): Record<ProficiencyStep, number> {
  const full = proficiencyPlanFor(sources, character);
  const own = classOnlyPlan(sources, character);
  const held = heldRefs(character, kind);
  const owned = ownedRefs(sources, character, kind);
  let fullChoice = full.skillChoice;
  let classChoice = own.skillChoice;
  if (kind === 'tool') {
    fullChoice = full.toolChoice;
    classChoice = own.toolChoice;
  }
  const forClass = short(classChoice, held, owned);
  return { class: forClass, origin: Math.max(0, short(fullChoice, held, owned) - forClass) };
}

/** A choice that shows `actual` picks made, whatever its pool counts itself. */
function showing(
  choose: number,
  from: ContentChoice[],
  actual: number,
  held: readonly string[],
  owned: readonly string[],
): ProficiencyChoice {
  const choice = { choose, from };
  return { ...choice, filled: actual - picked(choice, held, owned) };
}

function without(entries: readonly ContentChoice[], taken: readonly ContentChoice[]): ContentChoice[] {
  const refs = new Set(taken.map((entry) => entry.ref));
  return entries.filter((entry) => !refs.has(entry.ref));
}

function classStepChoice(
  sources: CreationSources,
  character: Character,
  kind: Kind,
  choice: ProficiencyChoice | null,
  granted: readonly ContentChoice[],
): ProficiencyChoice | null {
  if (choice === null) return null;
  const actual = choice.choose - openStepPicks(sources, character, kind).class;
  return showing(
    choice.choose,
    without(choice.from, granted),
    actual,
    heldRefs(character, kind),
    ownedRefs(sources, character, kind),
  );
}

function originStepChoice(
  sources: CreationSources,
  character: Character,
  kind: Kind,
  offered: ProficiencyChoice | null,
): ProficiencyChoice | null {
  if (offered === null) return null;
  const actual = offered.choose - openStepPicks(sources, character, kind).origin;
  return showing(
    offered.choose,
    offered.from,
    actual,
    heldRefs(character, kind),
    ownedRefs(sources, character, kind),
  );
}

/** Whether the background grants something the class list also offers. */
function overlaps(choice: ProficiencyChoice | null, granted: readonly ContentChoice[]): boolean {
  if (choice === null) return false;
  return without(choice.from, granted).length < choice.from.length;
}

function classPlan(sources: CreationSources, character: Character): ProficiencyPlan {
  const full = proficiencyPlanFor(sources, character);
  const own = classOnlyPlan(sources, character);
  return {
    ...full,
    skillChoice: classStepChoice(sources, character, 'skill', own.skillChoice, full.grantedSkills),
    toolChoice: classStepChoice(sources, character, 'tool', own.toolChoice, full.grantedTools),
  };
}

function originPlan(sources: CreationSources, character: Character): ProficiencyPlan {
  const full = proficiencyPlanFor(sources, character);
  const own = classOnlyPlan(sources, character);
  const background = backgroundDetail(sources, character);
  let skills: ProficiencyChoice | null = null;
  if (overlaps(own.skillChoice, background?.skills ?? [])) {
    skills = full.skillChoice;
  }
  let tools: ProficiencyChoice | null = null;
  const offered = background?.toolChoice ?? null;
  if (overlaps(own.toolChoice, background?.tools ?? [])) {
    tools = full.toolChoice;
  } else if (offered !== null) {
    tools = { choose: offered.choose, from: without(offered.from, full.grantedTools) };
  }
  return {
    ...full,
    skillChoice: originStepChoice(sources, character, 'skill', skills),
    toolChoice: originStepChoice(sources, character, 'tool', tools),
  };
}

export function stepProficiencies(
  sources: CreationSources & { character: Character },
  step: ProficiencyStep,
  t: Translate,
): StepProficiencies {
  const { character, content } = sources;
  const owned = ownedProficiencies(sources, character);
  let plan = classPlan(sources, character);
  if (step === 'origin') plan = originPlan(sources, character);
  const skills = skillGroup(plan, character.skills, owned.skills, content.skills, t);
  const tools = toolGroup(plan, character.tools, owned.tools, content.tools, t);
  if (step === 'origin') {
    return { plan, skills: choiceOnly(skills), tools: choiceOnly(tools) };
  }
  const background = backgroundDetail(sources, character)?.toolChoice?.from ?? [];
  const fromBackground = new Set(background.map((entry) => entry.ref));
  const other = tools.other.filter((entry) => !fromBackground.has(entry.ref));
  return { plan, skills, tools: { ...tools, other } };
}

/** Grants and leftovers are listed once, on the class step. */
function choiceOnly(group: ProficiencyGroup): ProficiencyGroup {
  return { granted: [], choice: group.choice, other: [] };
}

/** The held refs once the old background's are gone. One the class list offers
 *  stays when a class step that was complete would be left short without it. */
function kept(
  held: readonly string[],
  given: ReadonlySet<string>,
  choice: ProficiencyChoice | null,
  owned: readonly string[],
): Set<string> {
  const result = new Set(held.filter((ref) => !given.has(ref) || owned.includes(ref)));
  if (short(choice, held, owned) > 0) return result;
  for (const ref of held) {
    if (short(choice, [...result], owned) === 0) break;
    if (choice?.from.some((entry) => entry.ref === ref)) result.add(ref);
  }
  return result;
}

/** Takes away what the character's background gave, before another replaces
 *  it: its fixed grants and the picks from its tool choice. */
export function withoutBackgroundProficiencies(
  sources: CreationSources,
  character: Character,
): Character {
  const background = backgroundDetail(sources, character);
  if (background === undefined) return character;
  const own = classOnlyPlan(sources, character);
  const owned = ownedProficiencies(sources, character);
  const skills = new Set((background.skills ?? []).map((entry) => entry.ref));
  const tools = new Set(
    [...(background.tools ?? []), ...(background.toolChoice?.from ?? [])].map((entry) => entry.ref),
  );
  for (const entry of own.grantedSkills) skills.delete(entry.ref);
  for (const entry of own.grantedTools) tools.delete(entry.ref);
  const keptSkills = kept(heldRefs(character, 'skill'), skills, own.skillChoice, owned.skills);
  const keptTools = kept(heldRefs(character, 'tool'), tools, own.toolChoice, owned.tools);
  return {
    ...character,
    skills: character.skills.filter((entry) => keptSkills.has(entry.skill)),
    tools: character.tools.filter((entry) => keptTools.has(entry.tool)),
  };
}
