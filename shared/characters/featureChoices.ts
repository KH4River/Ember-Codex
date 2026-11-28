import type {
  Character,
  CharacterFeatureChoice,
  FeatureChoiceDetail,
  FeatureDetail,
} from '../models/Character';

/** One feature the character owns, with the level that gates its choices: the
 *  class level for a class feature, the character level otherwise. */
export interface FeatureScope {
  feature: FeatureDetail;
  level: number;
}

export interface FeatureChoiceValidation {
  warnings: string[];
}

const KNOWN_KINDS = new Set([
  'skill',
  'skill_expertise',
  'tool',
  'language',
  'origin_feat',
  'ability',
  'spell',
  'spellbook',
  'feature_option',
  'invocation',
]);

/** Warnings only. An incomplete or out-of-pool pick is kept; the page offers a
 *  repair, and strict rules can promote these to blockers. */
export function featureChoiceProblems(
  character: Character,
  scopes: readonly FeatureScope[],
): FeatureChoiceValidation {
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    for (const choice of scope.feature.choices ?? []) {
      const picks = picksFor(character, scope.feature.ref, choice.key);
      warnings.push(
        ...choiceWarnings(character, scope, choice, picks),
      );
      seen.add(`${scope.feature.ref}:${choice.key}`);
    }
  }
  for (const pick of character.featureChoices) {
    if (seen.has(`${pick.feature}:${pick.choiceKey}`)) continue;
    warnings.push(
      `the choice "${pick.choiceKey}" on feature "${pick.feature}" is kept but the feature is not on this character`,
    );
  }
  return { warnings };
}

function picksFor(
  character: Character,
  feature: string,
  key: string,
): CharacterFeatureChoice[] {
  return character.featureChoices.filter(
    (pick) => pick.feature === feature && pick.choiceKey === key,
  );
}

function choiceWarnings(
  character: Character,
  scope: FeatureScope,
  choice: FeatureChoiceDetail,
  picks: readonly CharacterFeatureChoice[],
): string[] {
  const warnings: string[] = [];
  const label = `the choice "${choice.key}" on ${scope.feature.name}`;
  if (!KNOWN_KINDS.has(choice.kind)) {
    warnings.push(`${label} uses the unknown kind "${choice.kind}"; it is kept read-only`);
    return warnings;
  }

  const expected = expectedCount(choice, scope.level);
  if (picks.length < expected) {
    warnings.push(`${label} needs ${expected} pick(s) but has ${picks.length}`);
  }
  if (picks.length > expected) {
    warnings.push(
      `${label} allows ${expected} pick(s) but has ${picks.length}; every pick is kept`,
    );
  }

  const unique = new Set(picks.map((pick) => payloadKey(pick.payload)));
  if (unique.size !== picks.length) {
    warnings.push(`${label} repeats a pick`);
  }

  const pool = new Set(choice.options.map((option) => optionKey(option)));
  for (const pick of picks) {
    const key = payloadKey(pick.payload);
    if (choice.options.length > 0 && !pool.has(key)) {
      warnings.push(`${label} keeps a pick outside its pool: ${key}`);
    }
    if (choice.kind === 'skill_expertise') {
      const skill = skillOf(pick);
      const proficient = character.skills.some(
        (entry) => entry.skill === skill && entry.proficient,
      );
      if (!proficient) {
        warnings.push(`${label} gives Expertise in ${skill}, which is not proficient`);
      }
    }
  }
  return warnings;
}

/** The total at this level, not an increment: the row with the highest level at
 *  or below the owner's level wins. */
export function expectedCount(choice: FeatureChoiceDetail, level: number): number {
  const reached = choice.counts
    .filter((entry) => entry.level <= level)
    .sort((left, right) => right.level - left.level);
  const row = reached[0];
  if (row !== undefined) return row.count;
  return choice.choose;
}

function payloadKey(payload: CharacterFeatureChoice['payload']): string {
  if ('skill' in payload) return `skill:${payload.skill}`;
  if ('tool' in payload) return `tool:${payload.tool}`;
  if ('language' in payload) return `language:${payload.language}`;
  if ('feat' in payload) return `feat:${payload.feat}`;
  if ('spell' in payload) return `spell:${payload.spell}`;
  if ('ability' in payload) return `ability:${payload.ability}`;
  if ('feature' in payload) return `feature:${payload.feature}`;
  if ('invocation' in payload) return `invocation:${payload.invocation}`;
  return `text:${payload.valueText}`;
}

function optionKey(option: FeatureChoiceDetail['options'][number]): string {
  if (option.ref === null) return `text:${option.text ?? ''}`;
  if (option.kind === 'ability') return `ability:${option.ref}`;
  return `${option.kind}:${option.ref}`;
}

function skillOf(pick: CharacterFeatureChoice): string {
  if ('skill' in pick.payload) return pick.payload.skill;
  return '';
}

/** The payload a pick contributes to the character's projection tables. The
 *  page calls this while building state, so the sheet reads one shape. */
export function featureChoiceProjections(
  choices: readonly CharacterFeatureChoice[],
): {
  skills: string[];
  tools: string[];
  languages: string[];
  originFeats: string[];
} {
  const skills: string[] = [];
  const tools: string[] = [];
  const languages: string[] = [];
  const originFeats: string[] = [];
  for (const pick of choices) {
    if ('skill' in pick.payload) skills.push(pick.payload.skill);
    if ('tool' in pick.payload) tools.push(pick.payload.tool);
    if ('language' in pick.payload) languages.push(pick.payload.language);
    if ('feat' in pick.payload) originFeats.push(pick.payload.feat);
  }
  return { skills, tools, languages, originFeats };
}
