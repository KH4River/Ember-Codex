import type { AbilityCode } from '../models/ContentPack';
import {
  ABILITY_CODES,
  type Character,
  type CharacterBackgroundAsi,
  type CharacterClass,
} from '../models/Character';
import { repeatableFeatRefs } from './ownedFeats';
import { abilityScoreProblems } from './abilityScores';
import { ownedProficiencies } from './creationPools';
import { featureRefsReached, visibleClassFeatures } from './creationReplacement';
import {
  classChoiceFor,
  featureScopes,
  proficiencyPlanFor,
  spellOptionsFor,
  subclassChoiceFor,
  totalLevel,
  type Translate,
} from './creationSources';
import type { CreationSheet } from './creationSummary';
import { effectiveAbilityScore } from './derive';
import { equipmentProblems } from './equipment';
import { featureChoiceProblems } from './featureChoices';
import { buildGrantPlan, grantPlanProblems } from './grants';
import { multiclassRequirementProblems } from './multiclass';
import { proficiencyProblems } from './proficiencies';
import { buildSpellPlan, spellContentProblems, spellPlanProblems } from './spells';

/** Findings that do not stop a save under the default rules. A player who
 *  wants a rules-clean character turns strict rules on, which blocks them. */
export function softFindings(sheet: CreationSheet, t: Translate): string[] {
  const scopes = featureScopes(sheet, sheet.character);
  return [
    ...featureChoiceProblems(sheet.character, scopes, t).warnings,
    ...equipmentProblems(sheet.character, sheet.content, t),
  ];
}

export function missingRequirements(sheet: CreationSheet, t: Translate): string[] {
  const { character, rules } = sheet;
  const problems = [
    ...basics(character, t),
    ...abilityScoreProblems(character, rules.abilityMethod, t),
    ...subclassProblems(sheet, t),
    ...proficiencyFindings(sheet, t),
    ...grantProblems(sheet, t),
    ...spellProblems(sheet, t),
    ...multiclassProblems(sheet, t),
  ];
  if (rules.strictRules) problems.push(...softFindings(sheet, t));
  return problems;
}

/** What the class features still ask the player to choose. Saving does not
 *  wait for these (they are soft findings), but the Class step is not
 *  finished while one is open: every 2024 class feature that says "choose"
 *  (Fighting Style, Expertise, Weapon Mastery, Metamagic) is part of the
 *  class. Species and background choices belong to the Origin step. */
export function classChoiceFindings(sheet: CreationSheet, t: Translate): string[] {
  const scopes = featureScopes(sheet, sheet.character).filter((scope) => scope.classRef != null);
  const owned = new Set(scopes.map((scope) => scope.feature.ref));
  const picks = sheet.character.featureChoices.filter((pick) => owned.has(pick.feature));
  return featureChoiceProblems({ ...sheet.character, featureChoices: picks }, scopes, t).warnings;
}

export function proficiencyFindings(sheet: CreationSheet, t: Translate): string[] {
  const { character } = sheet;
  return proficiencyProblems(
    proficiencyPlanFor(sheet, character),
    character,
    ownedProficiencies(sheet, character),
    t
  );
}

export function grantProblems(sheet: CreationSheet, t: Translate): string[] {
  const { character } = sheet;
  return [
    ...grantPlanProblems(
      buildGrantPlan(character.classes, sheet.classes),
      character.grantPicks,
      character.asiBonuses,
      true,
      t,
      repeatableFeatRefs(sheet.content.feats ?? [])
    ),
    ...featNeedProblems(sheet, t),
  ];
}

/** A saved feat whose feature the character no longer has, for example after
 *  the subclass that gave it was changed. */
function featNeedProblems(sheet: CreationSheet, t: Translate): string[] {
  const problems: string[] = [];
  for (const pick of sheet.character.grantPicks) {
    if (pick.feat === null) continue;
    const entry = sheet.character.classes.find((candidate) => candidate.class === pick.class);
    const choice = classChoiceFor(sheet, pick.class);
    const feat = sheet.classOptions[pick.class]?.feats.find((candidate) => candidate.ref === pick.feat);
    if (entry === undefined || choice === undefined || feat === undefined) continue;
    const features = visibleClassFeatures(choice, subclassChoiceFor(sheet, entry) ?? null, pick.level);
    const held = featureRefsReached(features, pick.level);
    for (const group of feat.featurePrereqs ?? []) {
      if (group.from.filter((feature) => held.has(feature.ref)).length >= group.choose) continue;
      problems.push(
        t({
          key: 'problem.grant.needsFeature',
          values: { feat: feat.ref, feature: group.from.map((feature) => feature.name).join(' / ') },
        }),
      );
    }
  }
  return problems;
}

export function multiclassProblems(sheet: CreationSheet, t: Translate): string[] {
  return multiclassRequirementProblems(
    sheet.character.classes,
    sheet.classes,
    abilityScores(sheet.character),
    sheet.rules.obeyMulticlassRequirements,
    t
  );
}

function basics(character: Character, t: Translate): string[] {
  const problems: string[] = [];
  if (character.name.trim() === '') problems.push(t({ key: 'problem.missing.name' }));
  if (character.species.trim() === '') problems.push(t({ key: 'problem.missing.species' }));
  if (character.background.trim() === '') {
    problems.push(t({ key: 'problem.missing.background' }));
  }
  if (character.classes.length === 0) problems.push(t({ key: 'problem.missing.class' }));
  if (totalLevel(character) > 20) problems.push(t({ key: 'problem.missing.totalLevel' }));
  if (!legalBackgroundAsi(character.backgroundAsi)) {
    problems.push(t({ key: 'problem.missing.backgroundAsi' }));
  }
  return problems;
}

/** The 2024 shapes: +2/+1 on two different abilities, or +1/+1/+1 on three. */
export function legalBackgroundAsi(rows: readonly CharacterBackgroundAsi[]): boolean {
  const abilities = new Set(rows.map((row) => row.ability));
  if (abilities.size !== rows.length) return false;
  if (rows.length === 2) {
    return rows.some((row) => row.bonus === 2) && rows.some((row) => row.bonus === 1);
  }
  if (rows.length === 3) return rows.every((row) => row.bonus === 1);
  return false;
}

/** A class that has opened its subclass by this level requires one. */
export function subclassProblems(sheet: CreationSheet, t: Translate): string[] {
  return sheet.character.classes
    .filter((entry) => needsSubclass(sheet, entry))
    .map(() => t({ key: 'problem.missing.subclass' }));
}

function needsSubclass(sheet: CreationSheet, entry: CharacterClass): boolean {
  const choice = classChoiceFor(sheet, entry.class);
  if (choice === undefined || choice.subclasses.length === 0) return false;
  const unlock = Math.min(...choice.subclasses.map((subclass) => subclass.unlockLevel));
  return entry.level >= unlock && entry.subclass === null;
}

export function spellProblems(sheet: CreationSheet, t: Translate): string[] {
  const { spells, cantrips } = sheet.character;
  const problems: string[] = [];
  for (const entry of sheet.character.classes) {
    const choice = classChoiceFor(sheet, entry.class);
    if (choice === undefined) continue;
    const plan = buildSpellPlan(choice, entry.level, subclassChoiceFor(sheet, entry));
    const options = spellOptionsFor(sheet, entry);
    problems.push(
      ...spellPlanProblems(plan, spells, cantrips, choice.ref, t),
      ...spellContentProblems(plan, spells, cantrips, choice.ref, options, t)
    );
  }
  return problems;
}

function abilityScores(character: Character): Record<AbilityCode, number> {
  const scores = {} as Record<AbilityCode, number>;
  for (const ability of ABILITY_CODES) {
    scores[ability] = effectiveAbilityScore(character, ability);
  }
  return scores;
}
