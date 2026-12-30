import { conditionLabel, languageLabel, skillLabel, toolLabel } from '../i18n/vocabulary';
import type {
  CharacterCondition,
  CharacterIdentity,
  CharacterLanguage,
  CharacterSkill,
  CharacterTool,
  ContentChoice,
  ProficiencyChoice,
  ProficiencyPlan,
} from '../models/Character';
import type { Translate } from './creationSources';

export interface CheckRow {
  ref: string;
  name: string;
  checked: boolean;
  disabled: boolean;
}

export interface ProficiencyGroup {
  granted: CheckRow[];
  choice: { choose: number; actual: number; rows: CheckRow[] } | null;
  /** Held but offered by nothing: shown so it can be removed. */
  other: { ref: string; name: string }[];
}

export function skillGroup(
  plan: ProficiencyPlan,
  skills: readonly CharacterSkill[],
  owned: readonly string[],
  content: readonly ContentChoice[],
  t: Translate
): ProficiencyGroup {
  return group(
    plan.grantedSkills,
    plan.skillChoice,
    skills.map((entry) => entry.skill),
    owned,
    (ref) => skillLabel(ref, contentName(content, ref), t)
  );
}

export function toolGroup(
  plan: ProficiencyPlan,
  tools: readonly CharacterTool[],
  owned: readonly string[],
  content: readonly ContentChoice[],
  t: Translate
): ProficiencyGroup {
  return group(
    plan.grantedTools,
    plan.toolChoice,
    tools.map((entry) => entry.tool),
    owned,
    (ref) => toolLabel(ref, contentName(content, ref), t)
  );
}

export function openProficiencyCount(groups: readonly ProficiencyGroup[]): number {
  return groups.reduce((sum, { choice }) => {
    if (choice === null) return sum;
    return sum + Math.max(0, choice.choose - choice.actual);
  }, 0);
}

export function languageRows(
  content: readonly ContentChoice[],
  languages: readonly CharacterLanguage[],
  t: Translate
): CheckRow[] {
  const held = new Set(languages.map((entry) => entry.language));
  return content.map((entry) => ({
    ref: entry.ref,
    name: languageLabel(entry.ref, entry.name, t),
    checked: held.has(entry.ref),
    disabled: false,
  }));
}

export function conditionRows(
  content: readonly ContentChoice[],
  conditions: readonly CharacterCondition[],
  t: Translate
): CheckRow[] {
  const held = new Set(conditions.map((entry) => entry.condition));
  return content.map((entry) => ({
    ref: entry.ref,
    name: conditionLabel(entry.ref, entry.name, t),
    checked: held.has(entry.ref),
    disabled: false,
  }));
}

export function toggleSkill(
  plan: ProficiencyPlan,
  skills: readonly CharacterSkill[],
  ref: string,
  checked: boolean,
  owned: readonly string[] = []
): CharacterSkill[] | null {
  const held = skills.map((entry) => entry.skill);
  const refs = toggled(plan.grantedSkills, plan.skillChoice, held, owned, ref, checked);
  if (refs === null) return null;
  const expertise = new Set(skills.filter((entry) => entry.expertise).map((entry) => entry.skill));
  return refs.map((skill) => ({ skill, proficient: true, expertise: expertise.has(skill) }));
}

export function toggleTool(
  plan: ProficiencyPlan,
  tools: readonly CharacterTool[],
  ref: string,
  checked: boolean,
  owned: readonly string[] = []
): CharacterTool[] | null {
  const held = tools.map((entry) => entry.tool);
  const refs = toggled(plan.grantedTools, plan.toolChoice, held, owned, ref, checked);
  if (refs === null) return null;
  return refs.map((tool) => ({ tool, proficient: true }));
}

export function toggleLanguage(
  languages: readonly CharacterLanguage[],
  ref: string,
  checked: boolean
): CharacterLanguage[] | null {
  if (!checked) return languages.filter((entry) => entry.language !== ref);
  if (languages.some((entry) => entry.language === ref)) return null;
  return [...languages, { language: ref }];
}

export function toggleCondition(
  conditions: readonly CharacterCondition[],
  ref: string,
  checked: boolean
): CharacterCondition[] {
  if (!checked) return conditions.filter((entry) => entry.condition !== ref);
  return [...conditions, { condition: ref, remainingRounds: null, severity: 1 }];
}

/** An empty box stores null: the identity fields are optional roleplaying
 *  aids, not validation gates. */
export function identityWith(
  identity: CharacterIdentity,
  field: keyof CharacterIdentity,
  value: string
): CharacterIdentity {
  let stored: string | null = value;
  if (value === '') stored = null;
  return { ...identity, [field]: stored };
}

function group(
  granted: readonly ContentChoice[],
  choice: ProficiencyChoice | null,
  held: readonly string[],
  owned: readonly string[],
  nameOf: (ref: string) => string
): ProficiencyGroup {
  const has = new Set(held);
  let counted: ProficiencyGroup['choice'] = null;
  if (choice !== null) {
    const actual = chosenCount(choice, held, owned);
    counted = {
      choose: choice.choose,
      actual,
      rows: choice.from.map((entry) => ({
        ref: entry.ref,
        name: nameOf(entry.ref),
        checked: has.has(entry.ref),
        disabled: !has.has(entry.ref) && actual >= choice.choose,
      })),
    };
  }
  const offered = new Set([
    ...granted.map((entry) => entry.ref),
    ...(choice?.from ?? []).map((entry) => entry.ref),
    ...owned,
  ]);
  return {
    granted: granted.map((entry) => ({
      ref: entry.ref,
      name: nameOf(entry.ref),
      checked: has.has(entry.ref),
      disabled: has.has(entry.ref),
    })),
    choice: counted,
    other: held.filter((ref) => !offered.has(ref)).map((ref) => ({ ref, name: nameOf(ref) })),
  };
}

/** The held refs after the press, grants first, or null when it is refused. */
function toggled(
  granted: readonly ContentChoice[],
  choice: ProficiencyChoice | null,
  held: readonly string[],
  owned: readonly string[],
  ref: string,
  checked: boolean
): string[] | null {
  const grants = granted.map((entry) => entry.ref);
  const isGrant = grants.includes(ref);
  if (isGrant && !checked) return null;
  if (!isGrant && checked) {
    if (choice === null || !choice.from.some((entry) => entry.ref === ref)) return null;
    if (chosenCount(choice, held, owned) >= choice.choose) return null;
  }
  const next = new Set(held);
  if (checked) next.add(ref);
  else next.delete(ref);
  return [...new Set([...grants, ...next])];
}

/** The class picks held: what a feature owns is its own pick, not the class's,
 *  even when the class pool offers the same skill. */
function chosenCount(
  choice: ProficiencyChoice,
  held: readonly string[],
  owned: readonly string[]
): number {
  const pool = new Set(choice.from.map((entry) => entry.ref));
  const picks = held.filter((ref) => pool.has(ref) && !owned.includes(ref)).length;
  return picks + (choice.filled ?? 0);
}

function contentName(content: readonly ContentChoice[], ref: string): string {
  return content.find((entry) => entry.ref === ref)?.name ?? ref;
}
