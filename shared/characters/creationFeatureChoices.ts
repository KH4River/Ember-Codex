import type { MessageKey } from '../i18n/en';
import { languageLabel, skillLabel, toolLabel } from '../i18n/vocabulary';
import {
  ABILITY_CODES,
  type CharacterFeatureChoice,
  type CharacterLanguage,
  type CharacterSkill,
  type CharacterTool,
  type ContentChoice,
  type FeatureChoiceDetail,
  type FeatureChoiceOption,
  type FeatureDetail,
  type SpellChoice,
} from '../models/Character';
import type { AbilityCode } from '../models/ContentPack';
import type { Translate } from './creationSources';
import { expectedCount, payloadKind } from './featureChoices';

export interface ChoiceInputs {
  features: readonly FeatureDetail[];
  level: number;
  /** For a choice counted by it. */
  proficiencyBonus: number;
  choices: readonly CharacterFeatureChoice[];
  proficientSkills: readonly CharacterSkill[];
  /** With the skills, what the character already has from anywhere. */
  heldTools: readonly CharacterTool[];
  heldLanguages: readonly CharacterLanguage[];
  /** The spells a `spell` or `spellbook` choice may name, already narrowed to
   *  this class level. */
  spells: readonly SpellChoice[];
  /** The refs in the character's book, for a choice whose pool is the book. */
  bookSpells: readonly string[];
  /** Every installed class's list, for a choice whose pool crosses classes. */
  allSpells: readonly SpellChoice[];
  /** The fallback when a spell choice names no band. */
  maxSpellLevel: number;
  /** The installed pools an open choice falls back to. */
  skills: readonly ContentChoice[];
  tools: readonly ContentChoice[];
  languages: readonly ContentChoice[];
  originFeats: readonly ContentChoice[];
  /** Origin feats another part of creation already granted. */
  excludedFeats: readonly string[];
  invocations: readonly ContentChoice[];
}

/** One option of a choice. A text-only option has no ref and no tick. */
export interface OptionRow {
  target: string;
  kind: string;
  ref: string;
  name: string;
  note: string | null;
  text: string | null;
  /** A metamagic option's point cost; null for every other row. */
  cost: number | null;
}

export interface ChoiceRow extends OptionRow {
  checked: boolean;
  disabled: boolean;
}

export interface ChoiceGroup {
  key: string;
  title: string;
  expected: number;
  picked: { pickNo: number; name: string }[];
  rows: ChoiceRow[];
  emptyMessage: string | null;
}

const CHOICE_TITLES: Record<string, MessageKey> = {
  ability: 'choice.ability',
  skill: 'choice.skill',
  skill_expertise: 'choice.skillExpertise',
  spell: 'choice.spell',
  spellbook: 'choice.spellbook',
  metamagic: 'choice.metamagic',
  tool: 'choice.tool',
  language: 'choice.language',
  origin_feat: 'choice.originFeat',
  invocation: 'choice.invocation',
  feature_option: 'choice.featureOption',
};

/** Kinds whose open pool is answered from installed content. An empty pool is
 *  a real state, not an unknown kind. */
const POOL_KINDS = new Set([
  'ability',
  'skill',
  'skill_expertise',
  'tool',
  'language',
  'origin_feat',
  'invocation',
]);

export function featureChoiceGroups(
  inputs: ChoiceInputs,
  t: Translate
): { feature: FeatureDetail; groups: ChoiceGroup[] }[] {
  return inputs.features
    .filter((feature) => (feature.choices ?? []).length > 0)
    .map((feature) => ({
      feature,
      groups: (feature.choices ?? []).map((choice) => choiceGroup(inputs, feature.ref, choice, t)),
    }));
}

/** The picks still to make across every choice. */
export function openPickCount(inputs: ChoiceInputs, t: Translate): number {
  return featureChoiceGroups(inputs, t)
    .flatMap((entry) => entry.groups)
    .reduce((sum, group) => sum + Math.max(0, group.expected - group.picked.length), 0);
}

/** A declared option list wins; an open pool is answered from content. */
export function optionRows(
  inputs: ChoiceInputs,
  choice: FeatureChoiceDetail,
  t: Translate
): OptionRow[] {
  let rows: OptionRow[];
  if (choice.options.length > 0) rows = choice.options.map((option) => namedRow(choice, option, t));
  else rows = poolRows(inputs, choice, t);
  if (choice.kind !== 'origin_feat') return rows;
  return rows.map((row) => {
    if (!inputs.excludedFeats.includes(row.ref)) return row;
    return { ...row, note: t({ key: 'creation.featureChoices.alreadyChosen' }) };
  });
}

export function toggleFeatureChoice(
  inputs: ChoiceInputs,
  feature: string,
  key: string,
  kind: string,
  ref: string,
  checked: boolean
): CharacterFeatureChoice[] | null {
  const choice = inputs.features
    .find((entry) => entry.ref === feature)
    ?.choices?.find((entry) => entry.key === key);
  if (choice === undefined) return null;
  if (!checked) {
    return inputs.choices.filter(
      (pick) => !(pick.feature === feature && pick.choiceKey === key && matches(pick, kind, ref))
    );
  }
  if (kind === 'origin_feat' && inputs.excludedFeats.includes(ref)) return null;
  if (heldRefs(inputs, choice.kind).has(ref)) return null;
  const current = picksFor(inputs, feature, key);
  if (current.length >= expectedFor(inputs, choice)) return null;
  const pick: CharacterFeatureChoice = {
    feature,
    choiceKey: key,
    pickNo: Math.max(0, ...current.map((entry) => entry.pickNo)) + 1,
    payload: payloadFor(kind, ref),
  };
  if (kind === 'ability' && choice.abilityBonus !== undefined && choice.abilityBonus !== null) {
    pick.bonus = choice.abilityBonus;
  }
  if (kind === 'ability' && choice.abilityMax !== undefined && choice.abilityMax !== null) {
    pick.bonusMax = choice.abilityMax;
  }
  return [...inputs.choices, pick];
}

function choiceGroup(
  inputs: ChoiceInputs,
  feature: string,
  choice: FeatureChoiceDetail,
  t: Translate
): ChoiceGroup {
  const picks = picksFor(inputs, feature, choice.key);
  const expected = expectedFor(inputs, choice);
  const options = optionRows(inputs, choice, t);
  const held = heldRefs(inputs, choice.kind);
  return {
    key: choice.key,
    title: choiceTitle(choice, t),
    expected,
    picked: picks.map((pick) => ({ pickNo: pick.pickNo, name: pickName(options, pick) })),
    rows: options.map((row) => {
      const checked = picks.some((pick) => matches(pick, row.kind, row.ref));
      // Unticking a pick takes what it gave, so what is held is not offered.
      if (!checked && held.has(row.ref)) return { ...row, checked: true, disabled: true };
      const excluded = choice.kind === 'origin_feat' && inputs.excludedFeats.includes(row.ref);
      return { ...row, checked, disabled: !checked && (excluded || picks.length >= expected) };
    }),
    emptyMessage: emptyMessage(options, choice, t),
  };
}

function picksFor(inputs: ChoiceInputs, feature: string, key: string): CharacterFeatureChoice[] {
  return inputs.choices.filter((pick) => pick.feature === feature && pick.choiceKey === key);
}

function expectedFor(inputs: ChoiceInputs, choice: FeatureChoiceDetail): number {
  return expectedCount(choice, inputs.level, inputs.proficiencyBonus);
}

/** What a pick of this kind would give that the character already has. A skill
 *  that already has Expertise cannot gain it again: the Ranger's feature says
 *  "Choose one of your skill proficiencies with which you lack Expertise". */
function heldRefs(inputs: ChoiceInputs, kind: string): Set<string> {
  if (kind === 'skill') {
    const proficient = inputs.proficientSkills.filter((entry) => entry.proficient);
    return new Set(proficient.map((entry) => entry.skill));
  }
  if (kind === 'skill_expertise') {
    const expert = inputs.proficientSkills.filter((entry) => entry.expertise);
    return new Set(expert.map((entry) => entry.skill));
  }
  if (kind === 'tool') return new Set(inputs.heldTools.map((entry) => entry.tool));
  if (kind === 'language') return new Set(inputs.heldLanguages.map((entry) => entry.language));
  return new Set();
}

/** A pick answers a row when it is what pressing that row writes. */
function matches(pick: CharacterFeatureChoice, kind: string, ref: string): boolean {
  return JSON.stringify(pick.payload) === JSON.stringify(payloadFor(kind, ref));
}

function payloadFor(kind: string, ref: string): CharacterFeatureChoice['payload'] {
  const field = payloadKind(kind);
  if (field === 'ability') return { ability: ref as AbilityCode };
  if (field === 'skill') return { skill: ref };
  if (field === 'tool') return { tool: ref };
  if (field === 'language') return { language: ref };
  if (field === 'origin_feat') return { feat: ref };
  if (field === 'spell') return { spell: ref };
  if (field === 'feature_option') return { feature: ref };
  if (field === 'invocation') return { invocation: ref };
  return { valueText: ref };
}

/** So the summary reads as the player's own words rather than a ref. */
function pickName(options: readonly OptionRow[], pick: CharacterFeatureChoice): string {
  if ('ability' in pick.payload) return pick.payload.ability;
  if ('valueText' in pick.payload) {
    const text = pick.payload.valueText;
    return options.find((row) => row.ref === text)?.name ?? text;
  }
  const target = String(Object.values(pick.payload)[0]);
  return options.find((row) => row.ref === target)?.name ?? target;
}

/** Why a choice has no rows. An empty spell pool names the missing content;
 *  an unknown kind stays read-only instead of inventing a list. */
function emptyMessage(
  options: readonly OptionRow[],
  choice: FeatureChoiceDetail,
  t: Translate
): string | null {
  if (options.length > 0) return null;
  if (choice.kind === 'spell' || choice.kind === 'spellbook') {
    return t({ key: 'creation.featureChoices.noSpells' });
  }
  if (POOL_KINDS.has(choice.kind)) return null;
  return t({ key: 'creation.featureChoices.openPool' });
}

function choiceTitle(choice: FeatureChoiceDetail, t: Translate): string {
  const key = CHOICE_TITLES[choice.kind];
  if (key !== undefined) return t({ key });
  return choice.kind
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** A book holds leveled spells only; a plain `spell` choice may take a cantrip
 *  too. A choice can also draw from the character's own book. */
function spellPool(inputs: ChoiceInputs, choice: FeatureChoiceDetail): SpellChoice[] {
  let pool = inputs.spells;
  if (choice.pool === 'any_class') pool = inputs.allSpells;
  const listClass = choice.spellClass;
  if (listClass !== undefined) {
    pool = inputs.allSpells.filter((spell) => spell.classes?.includes(listClass));
  }
  if (choice.pool === 'spellbook') {
    pool = pool.filter((spell) => inputs.bookSpells.includes(spell.ref));
  }
  if (choice.kind === 'spellbook') pool = pool.filter((spell) => spell.level > 0);
  const min = choice.minSpellLevel ?? 0;
  const max = choice.maxSpellLevel ?? inputs.maxSpellLevel;
  return pool.filter((spell) => spell.level >= min && spell.level <= max);
}

function poolRows(inputs: ChoiceInputs, choice: FeatureChoiceDetail, t: Translate): OptionRow[] {
  if (choice.kind === 'ability') {
    return ABILITY_CODES.map((ability) => poolRow('ability', ability, ability));
  }
  if (choice.kind === 'skill_expertise') return expertiseRows(inputs, t);
  if (choice.kind === 'spell' || choice.kind === 'spellbook') {
    return spellPool(inputs, choice).map((spell) => ({
      target: spell.ref,
      kind: choice.kind,
      ref: spell.ref,
      name: spell.name,
      note: t({ key: 'creation.featureChoices.level', values: { level: spell.level } }),
      text: spell.description,
      cost: null,
    }));
  }
  if (choice.kind === 'skill') {
    return inputs.skills.map((entry) =>
      poolRow('skill', entry.ref, skillLabel(entry.ref, entry.name, t))
    );
  }
  if (choice.kind === 'tool') {
    return inputs.tools.map((entry) =>
      poolRow('tool', entry.ref, toolLabel(entry.ref, entry.name, t))
    );
  }
  if (choice.kind === 'language') {
    return inputs.languages.map((entry) =>
      poolRow('language', entry.ref, languageLabel(entry.ref, entry.name, t))
    );
  }
  if (choice.kind === 'origin_feat') return namedRows('origin_feat', inputs.originFeats);
  if (choice.kind === 'invocation') return namedRows('invocation', inputs.invocations);
  return [];
}

/** Only a proficient skill can gain Expertise; an imported character can carry
 *  a row that is not. */
function expertiseRows(inputs: ChoiceInputs, t: Translate): OptionRow[] {
  return inputs.proficientSkills
    .filter((entry) => entry.proficient)
    .map((entry) => {
      const name = inputs.skills.find((skill) => skill.ref === entry.skill)?.name ?? entry.skill;
      return poolRow('skill', entry.skill, skillLabel(entry.skill, name, t));
    });
}

function namedRows(kind: string, entries: readonly ContentChoice[]): OptionRow[] {
  return entries.map((entry) => poolRow(kind, entry.ref, entry.name));
}

/** The catalogue speaks for the standard skills, tools and languages. */
const VOCABULARY_LABELS: Record<string, (ref: string, name: string, t: Translate) => string> = {
  skill: skillLabel,
  tool: toolLabel,
  language: languageLabel,
};

function namedRow(choice: FeatureChoiceDetail, option: FeatureChoiceOption, t: Translate): OptionRow {
  let name = option.name;
  if (name === '') name = option.text ?? '';
  const label = VOCABULARY_LABELS[option.kind];
  if (label !== undefined && option.ref !== null) name = label(option.ref, name, t);
  return {
    target: option.ref ?? name,
    kind: choice.kind,
    ref: option.ref ?? '',
    name,
    note: null,
    text: option.description,
    cost: option.cost ?? null,
  };
}

function poolRow(kind: string, ref: string, name: string): OptionRow {
  return { target: ref, kind, ref, name, note: null, text: null, cost: null };
}
