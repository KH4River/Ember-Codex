import type {
  Character,
  CharacterFeatureChoice,
  FeatureChoiceDetail,
  FeatureDetail,
} from '../models/Character';
import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Ref } from '../models/ContentPack';
import { FEATURE_CHOICE_KINDS } from '../models/ContentPack';

type Translate = (message: MessageRef) => string;

const defaultTranslate: Translate = (message) => translate(EN, message);

/** One feature the character owns, with the level that gates its choices: the
 *  class level for a class feature, the character level otherwise. `classRef`
 *  is the class that owns a class feature; null or absent for a species,
 *  variant or background feature. */
export interface FeatureScope {
  feature: FeatureDetail;
  level: number;
  classRef?: Ref | null;
  /** The character's proficiency bonus, for a choice counted by it. */
  proficiencyBonus?: number;
}

export interface FeatureChoiceValidation {
  warnings: string[];
}

const KNOWN_KINDS = new Set<string>(FEATURE_CHOICE_KINDS);

/** Warnings only. An incomplete or out-of-pool pick is kept; the page offers a
 *  repair, and strict rules can promote these to blockers. */
export function featureChoiceProblems(
  character: Character,
  scopes: readonly FeatureScope[],
  t: Translate = defaultTranslate,
): FeatureChoiceValidation {
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    for (const choice of scope.feature.choices ?? []) {
      const picks = picksFor(character, scope.feature.ref, choice.key);
      warnings.push(...choiceWarnings(character, scope, choice, picks, t));
      seen.add(`${scope.feature.ref}:${choice.key}`);
    }
  }
  for (const pick of character.featureChoices) {
    if (seen.has(`${pick.feature}:${pick.choiceKey}`)) continue;
    warnings.push(
      t({
        key: 'problem.choice.detached',
        values: { choice: pick.choiceKey, feature: pick.feature },
      }),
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
  t: Translate,
): string[] {
  const warnings: string[] = [];
  const label = t({
    key: 'problem.choice.label',
    values: { choice: choice.key, feature: scope.feature.name },
  });
  if (!KNOWN_KINDS.has(choice.kind)) {
    warnings.push(t({ key: 'problem.choice.unknownKind', values: { label, kind: choice.kind } }));
    return warnings;
  }

  const expected = expectedCount(choice, scope.level, scope.proficiencyBonus);
  if (picks.length < expected) {
    warnings.push(
      t({
        key: 'problem.choice.needs',
        values: { label, expected, actual: picks.length },
      }),
    );
  }
  if (picks.length > expected) {
    warnings.push(
      t({
        key: 'problem.choice.allows',
        values: { label, expected, actual: picks.length },
      }),
    );
  }

  const repeatable = new Set(
    choice.options.filter((option) => option.repeatable === true).map((option) => optionKey(option)),
  );
  const once = picks.map((pick) => payloadKey(pick.payload)).filter((key) => !repeatable.has(key));
  if (new Set(once).size !== once.length) {
    warnings.push(t({ key: 'problem.choice.repeats', values: { label } }));
  }

  const pool = new Set(choice.options.map((option) => optionKey(option)));
  for (const pick of picks) {
    const key =
      choice.kind === 'metamagic' && 'valueText' in pick.payload
        ? `metamagic:${pick.payload.valueText}`
        : payloadKey(pick.payload);
    if (choice.options.length > 0 && !pool.has(key)) {
      warnings.push(t({ key: 'problem.choice.outsidePool', values: { label, key } }));
    }
    if (choice.kind === 'skill_expertise') {
      const skill = skillOf(pick);
      const proficient = character.skills.some(
        (entry) => entry.skill === skill && entry.proficient,
      );
      if (!proficient) {
        warnings.push(t({ key: 'problem.choice.expertise', values: { label, skill } }));
      }
    }
  }
  return warnings;
}

/** Keep only the picks a live scope still opens, so a class or species change
 *  does not leave a pick (and the skill it projected) behind. */
export function syncFeatureChoices(
  choices: readonly CharacterFeatureChoice[],
  scopes: readonly FeatureScope[],
): { choices: CharacterFeatureChoice[]; removed: CharacterFeatureChoice[] } {
  const kept: CharacterFeatureChoice[] = [];
  const removed: CharacterFeatureChoice[] = [];
  for (const pick of choices) {
    if (pickIsOpen(pick, scopes)) {
      kept.push(pick);
    } else {
      removed.push(pick);
    }
  }
  return { choices: kept, removed };
}

function pickIsOpen(
  pick: CharacterFeatureChoice,
  scopes: readonly FeatureScope[],
): boolean {
  for (const scope of scopes) {
    if (scope.feature.ref !== pick.feature) continue;
    const choice = (scope.feature.choices ?? []).find(
      (entry) => entry.key === pick.choiceKey,
    );
    if (choice === undefined) return false;
    return pick.pickNo >= 1 && pick.pickNo <= expectedCount(choice, scope.level, scope.proficiencyBonus);
  }
  return false;
}

/** The total at this level, not an increment: the row with the highest level at
 *  or below the owner's level wins. A choice counted by the proficiency bonus
 *  uses that instead; the default 2 is the level-1 bonus when a caller has no
 *  character level to hand. */
export function expectedCount(
  choice: FeatureChoiceDetail,
  level: number,
  proficiencyBonus = 2,
): number {
  if (choice.countBasis === 'proficiency') return Math.max(0, proficiencyBonus);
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
  if ('feat' in payload) return `origin_feat:${payload.feat}`;
  if ('spell' in payload) return `spell:${payload.spell}`;
  if ('ability' in payload) return `ability:${payload.ability}`;
  if ('feature' in payload) return `feature_option:${payload.feature}`;
  if ('invocation' in payload) return `invocation:${payload.invocation}`;
  return `text:${payload.valueText}`;
}

function optionKey(option: FeatureChoiceDetail['options'][number]): string {
  if (option.ref === null) return `text:${option.text ?? ''}`;
  if (option.kind === 'ability') return `ability:${option.ref}`;
  return `${payloadKind(option.kind)}:${option.ref}`;
}

/** The payload field a kind writes. A book pick and a known cantrip are stored
 *  as spells, and the Expertise choice as a skill, so the pool and the pick
 *  agree. */
export function payloadKind(kind: string): string {
  if (kind === 'spellbook' || kind === 'known_cantrip') return 'spell';
  if (kind === 'skill_expertise') return 'skill';
  if (kind === 'fighting_style') return 'origin_feat';
  return kind;
}

function skillOf(pick: CharacterFeatureChoice): string {
  if ('skill' in pick.payload) return pick.payload.skill;
  return '';
}

/** The payload a pick contributes to the character's projection tables. The
 *  page calls this while building state, so the sheet reads one shape. An
 *  Expertise pick is a skill pick that also raises the skill's flag, so the
 *  feature definitions are needed to tell the two kinds apart. */
export function featureChoiceProjections(
  choices: readonly CharacterFeatureChoice[],
  features: readonly FeatureDetail[] = [],
): {
  skills: string[];
  expertise: string[];
  tools: string[];
  languages: string[];
  originFeats: string[];
  invocations: string[];
  /** Spells a feature granted, with the kind that decides their cap rule. */
  spellPicks: FeatureSpellPick[];
} {
  const kinds = choiceKinds(features);
  const skills: string[] = [];
  const expertise: string[] = [];
  const tools: string[] = [];
  const languages: string[] = [];
  const originFeats: string[] = [];
  const invocations: string[] = [];
  const spellPicks: FeatureSpellPick[] = [];
  for (const pick of choices) {
    const kind = kinds.get(`${pick.feature}:${pick.choiceKey}`);
    if ('skill' in pick.payload) {
      skills.push(pick.payload.skill);
      if (kind === 'skill_expertise') {
        expertise.push(pick.payload.skill);
      }
    }
    if ('tool' in pick.payload) tools.push(pick.payload.tool);
    if ('language' in pick.payload) languages.push(pick.payload.language);
    // A Fighting Style feat is held through its pick, not as an Origin feat.
    if ('feat' in pick.payload && kind !== 'fighting_style') originFeats.push(pick.payload.feat);
    if ('invocation' in pick.payload) invocations.push(pick.payload.invocation);
    if ('spell' in pick.payload) {
      if (kind === 'spell' || kind === 'spellbook') {
        spellPicks.push({
          feature: pick.feature,
          spell: pick.payload.spell,
          kind,
        });
      }
    }
  }
  return { skills, expertise, tools, languages, originFeats, invocations, spellPicks };
}

/** A spell a feature choice holds. A `spell` pick is granted: it does not
 *  count against the class's cap. A `spellbook` pick is a book row instead. */
export interface FeatureSpellPick {
  feature: Ref;
  spell: Ref;
  kind: 'spell' | 'spellbook';
}

function choiceKinds(
  features: readonly FeatureDetail[],
): Map<string, string> {
  const kinds = new Map<string, string>();
  for (const feature of features) {
    for (const choice of feature.choices ?? []) {
      kinds.set(`${feature.ref}:${choice.key}`, choice.kind);
    }
    for (const [key, kind] of choiceKinds(feature.options ?? [])) {
      kinds.set(key, kind);
    }
  }
  return kinds;
}
