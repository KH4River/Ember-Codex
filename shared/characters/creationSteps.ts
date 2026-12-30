import type { MessageKey } from '../i18n/en';
import type { PremadeChoice } from '../models/Character';
import { abilityScoreProblems } from './abilityScores';
import {
  classChoiceFindings,
  grantProblems,
  legalBackgroundAsi,
  multiclassProblems,
  proficiencyFindings,
  spellProblems,
  subclassProblems,
} from './creationRequirements';
import type { Translate } from './creationSources';
import type { CreationState } from './creationStore';
import { saveLabel, type CreationMode, type CreationSheet } from './creationSummary';
import { equipmentProblems } from './equipment';
import { openStepPicks, type ProficiencyStep } from './stepProficiencies';

/** The desktop's tabs, in order. */
export const CREATION_TABS = [
  'creation.tab.rules',
  'creation.tab.class',
  'creation.tab.background',
  'creation.tab.species',
  'creation.tab.abilities',
  'creation.tab.equipment',
  'creation.tab.details',
] as const;

/** The phone's steps, which group related tabs. */
export const CREATION_STEPS = ['rules', 'class', 'origin', 'abilities', 'gear', 'details'] as const;

export type CreationStepId = (typeof CREATION_STEPS)[number];

export type CreationPosition = CreationStepId | 'review';

export const STEP_LABELS: Record<CreationPosition, MessageKey> = {
  rules: 'creation.step.rules',
  class: 'creation.step.class',
  origin: 'creation.step.origin',
  abilities: 'creation.step.abilities',
  gear: 'creation.step.gear',
  details: 'creation.step.details',
  review: 'creation.step.review',
};

export interface CreationScreen {
  /** A new character picks a starting point first. */
  choosingMode: boolean;
  /** The generated modes open the steps only after a character exists. */
  showSteps: boolean;
  /** A generated mode has made its character. */
  hasResult: boolean;
  showsForm: boolean;
}

export function creationScreen(
  isNew: boolean,
  state: Pick<CreationState, 'mode' | 'hasGenerated' | 'rebuilding'>,
): CreationScreen {
  const { mode, hasGenerated, rebuilding } = state;
  const hasResult = mode !== 'step-by-step' && hasGenerated;
  return {
    choosingMode: isNew && mode === null,
    showSteps: !isNew || mode === 'step-by-step' || hasGenerated,
    hasResult,
    showsForm: !hasResult || rebuilding,
  };
}

/** A character that is already filled in opens at its review. */
export function startPosition(isNew: boolean, screen: CreationScreen): CreationPosition {
  if (!isNew || screen.hasResult) return 'review';
  return CREATION_STEPS[0];
}

export function nextPosition(position: CreationPosition): CreationPosition {
  if (position === 'review') return position;
  return CREATION_STEPS[CREATION_STEPS.indexOf(position) + 1] ?? 'review';
}

/** Null on the first step: back leaves the steps. */
export function previousPosition(position: CreationPosition): CreationPosition | null {
  if (position === 'review') return CREATION_STEPS[CREATION_STEPS.length - 1];
  return CREATION_STEPS[CREATION_STEPS.indexOf(position) - 1] ?? null;
}

/** The one-screen mode whose form is showing, if any. */
export function openForm(
  mode: CreationMode | null,
  screen: CreationScreen,
): 'quick-build' | 'premade' | null {
  if (mode === null || mode === 'step-by-step' || !screen.showsForm) return null;
  return mode;
}

export type BackStep = { to: CreationPosition } | 'closeForm' | 'chooseMode' | 'leave';

export function backStep(
  isNew: boolean,
  mode: CreationMode | null,
  screen: CreationScreen,
  position: CreationPosition,
): BackStep {
  if (screen.choosingMode) return 'leave';
  if (openForm(mode, screen) !== null) {
    if (screen.hasResult) return 'closeForm';
    return 'chooseMode';
  }
  const previous = previousPosition(position);
  if (previous !== null) return { to: previous };
  if (isNew) return 'chooseMode';
  return 'leave';
}

function openPicks(sheet: CreationSheet, step: ProficiencyStep): number {
  return (
    openStepPicks(sheet, sheet.character, 'skill')[step] +
    openStepPicks(sheet, sheet.character, 'tool')[step]
  );
}

/** A shortfall the background opened belongs to the origin step. */
function classStepProficiencies(sheet: CreationSheet, t: Translate): string[] {
  if (openPicks(sheet, 'class') === 0 && openPicks(sheet, 'origin') > 0) return [];
  return proficiencyFindings(sheet, t);
}

const FINISHED: Record<CreationStepId, (sheet: CreationSheet, t: Translate) => boolean> = {
  rules: () => true,
  class: (sheet, t) =>
    sheet.character.classes.length > 0 &&
    [
      ...classChoiceFindings(sheet, t),
      ...subclassProblems(sheet, t),
      ...grantProblems(sheet, t),
      ...spellProblems(sheet, t),
      ...multiclassProblems(sheet, t),
      ...classStepProficiencies(sheet, t),
    ].length === 0,
  origin: (sheet) =>
    openPicks(sheet, 'origin') === 0 &&
    sheet.character.species !== '' &&
    sheet.character.background !== '' &&
    legalBackgroundAsi(sheet.character.backgroundAsi),
  abilities: ({ character, rules }, t) =>
    abilityScoreProblems(character, rules.abilityMethod, t).length === 0,
  gear: ({ character, content }, t) =>
    character.classes.length > 0 && equipmentProblems(character, content, t).length === 0,
  details: ({ character }) => character.name.trim() !== '',
};

/** The steps the list ticks. */
export function finishedSteps(sheet: CreationSheet, t: Translate): Set<CreationStepId> {
  return new Set(CREATION_STEPS.filter((step) => FINISHED[step](sheet, t)));
}

/** The review's button: a new character is created, a stored one saved. */
export function createLabel(
  isNew: boolean,
  soft: readonly string[],
  busy: boolean,
  t: Translate,
): string {
  if (isNew && !busy && soft.length === 0) return t({ key: 'creation.create' });
  return saveLabel(soft, busy, t);
}

/** A premade starts at level 1; its pack is the first part of its ref. */
export function premadeLine(
  premade: Pick<PremadeChoice, 'ref' | 'className' | 'speciesName'>,
  t: Translate,
): string {
  return t({
    key: 'creation.premade.line',
    values: {
      class: premade.className,
      species: premade.speciesName,
      pack: premade.ref.split('/')[0],
    },
  });
}
