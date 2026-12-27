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
  type InvocationChoice,
  type SpellChoice,
} from '../models/Character';
import type { AbilityCode, CantripNeed } from '../models/ContentPack';
import { reaches } from './cantripRange';
import type { Translate } from './creationSources';
import { expectedCount, payloadKind } from './featureChoices';
import { invocationPicks, picksOfCopy, withoutInvocation } from './invocationChoices';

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
  /** Every feat the character has, for a choice that asks for another one. */
  heldFeats: readonly string[];
  invocations: readonly InvocationChoice[];
  /** The choices those invocations open, as one copy opens them. */
  invocationChoices: readonly FeatureChoiceDetail[];
  /** The cantrips the character has as this class's. */
  knownCantrips: readonly SpellChoice[];
  /** Every spell the character already has prepared, cantrips included. */
  preparedSpells: readonly string[];
  /** Picks already made that cannot be taken back here. */
  locked?: readonly CharacterFeatureChoice[];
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
  /** Which pick the row shows, for an option that can be taken again. */
  pickNo?: number;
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
  fighting_style: 'choice.fightingStyle',
  skill_or_tool: 'choice.skillOrTool',
  known_cantrip: 'choice.cantrip',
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
  'skill_or_tool',
]);

export function featureChoiceGroups(
  inputs: ChoiceInputs,
  t: Translate
): { feature: FeatureDetail; groups: ChoiceGroup[] }[] {
  return inputs.features
    .filter((feature) => (feature.choices ?? []).length > 0)
    .map((feature) => ({
      feature,
      groups: (feature.choices ?? [])
        .map((choice) => choiceGroup(inputs, feature.ref, choice, t))
        .filter((group) => group.expected > 0 || group.picked.length > 0),
    }))
    .filter((entry) => entry.groups.length > 0);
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
  if (choice.kind === 'invocation') {
    return rows.map((row) => ({ ...row, ...invocationText(inputs, row.ref, t) }));
  }
  if (choice.kind !== 'origin_feat') return rows;
  return rows.map((row) => {
    if (!inputs.excludedFeats.includes(row.ref)) return row;
    return { ...row, note: t({ key: 'creation.featureChoices.alreadyChosen' }) };
  });
}

/** The names a choice's new picks read as, for a list of what changed. */
export function pickNames(
  inputs: ChoiceInputs,
  feature: string,
  choice: FeatureChoiceDetail,
  picks: readonly CharacterFeatureChoice[],
  t: Translate
): string[] {
  const options = optionRows(inputs, choice, t);
  return picks
    .filter((pick) => pick.feature === feature && pick.choiceKey === choice.key)
    .map((pick) => pickName(options, pick));
}

export function toggleFeatureChoice(
  inputs: ChoiceInputs,
  feature: string,
  key: string,
  kind: string,
  ref: string,
  checked: boolean,
  pickNo?: number
): CharacterFeatureChoice[] | null {
  const choice = inputs.features
    .find((entry) => entry.ref === feature)
    ?.choices?.find((entry) => entry.key === key);
  if (choice === undefined) return null;
  const held = picksFor(inputs, feature, key).find(
    (pick) => matches(pick, kind, ref) && (pickNo === undefined || pick.pickNo === pickNo)
  );
  if (!checked) {
    if (held === undefined || isHeldFast(inputs, held)) return null;
    if (isInvocation(held)) {
      return withoutInvocation(inputs.choices, held, inputs.invocationChoices);
    }
    return inputs.choices.filter((pick) => pick !== held);
  }
  if (kind === 'origin_feat' && inputs.excludedFeats.includes(ref)) return null;
  if (heldFor(inputs, choice).has(ref)) return null;
  if (kind === 'invocation' && !invocationNeedsMet(inputs, ref)) return null;
  const current = picksFor(inputs, feature, key);
  if (current.length >= expectedFor(inputs, choice)) return null;
  const pick: CharacterFeatureChoice = {
    feature,
    choiceKey: key,
    pickNo: lowestFreePick(current),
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
  const held = heldFor(inputs, choice);
  const rows = options.flatMap((row): ChoiceRow[] | ChoiceRow => {
    if (choice.kind === 'invocation') return invocationRows(inputs, feature, row, picks, expected, t);
    const pick = picks.find((entry) => matches(entry, row.kind, row.ref));
    if (pick !== undefined) return { ...row, checked: true, disabled: isHeldFast(inputs, pick) };
    // Unticking a pick takes what it gave, so what is held is not offered.
    if (held.has(row.ref)) return { ...row, checked: true, disabled: true };
    const excluded = choice.kind === 'origin_feat' && inputs.excludedFeats.includes(row.ref);
    const disabled = excluded || picks.length >= expected;
    return { ...row, checked: false, disabled };
  });
  return {
    key: choice.key,
    title: groupTitle(inputs, choice, t),
    expected,
    picked: picks.map((pick) => ({
      pickNo: pick.pickNo,
      name: rows.find((row) => row.pickNo === pick.pickNo)?.name ?? pickName(options, pick),
    })),
    rows,
    emptyMessage: emptyMessage(options, choice, t),
  };
}

/** A row for each time the invocation was taken, and one to take it when it is
 *  not or can be again. */
function invocationRows(
  inputs: ChoiceInputs,
  feature: string,
  row: OptionRow,
  picks: readonly CharacterFeatureChoice[],
  expected: number,
  t: Translate
): ChoiceRow[] {
  const taken = invocationPicks(picks, row.ref).map((pick, at) => ({
    ...row,
    name: invocationName(inputs, feature, row, at + 1, t),
    target: `${row.target}:${pick.pickNo}`,
    pickNo: pick.pickNo,
    checked: true,
    disabled: isHeldFast(inputs, pick),
  }));
  const isFull = picks.length >= expected;
  const open = !isFull && invocationNeedsMet(inputs, row.ref);
  if (taken.length > 0 && (!open || !isRepeatable(inputs, row.ref))) return taken;
  return [...taken, { ...row, checked: false, disabled: !open }];
}

/** "Agonizing Blast (Eldritch Blast)": what tells one copy from the next. */
function invocationName(
  inputs: ChoiceInputs,
  feature: string,
  row: OptionRow,
  copy: number,
  t: Translate
): string {
  if (!isRepeatable(inputs, row.ref)) return row.name;
  const names = openedBy(inputs, row.ref).flatMap((choice) => {
    const options = optionRows(inputs, choice, t);
    return picksOfCopy(inputs.choices, feature, choice, copy).map((pick) => pickName(options, pick));
  });
  if (names.length === 0) return row.name;
  return `${row.name} (${names.join(', ')})`;
}

function isRepeatable(inputs: ChoiceInputs, ref: string): boolean {
  return inputs.invocations.some((entry) => entry.ref === ref && entry.repeatable);
}

/** The choices one copy of the invocation opens. */
function openedBy(inputs: ChoiceInputs, ref: string): FeatureChoiceDetail[] {
  return inputs.invocationChoices.filter((choice) => choice.invocation === ref);
}

function picksFor(inputs: ChoiceInputs, feature: string, key: string): CharacterFeatureChoice[] {
  return inputs.choices.filter((pick) => pick.feature === feature && pick.choiceKey === key);
}

function expectedFor(inputs: ChoiceInputs, choice: FeatureChoiceDetail): number {
  return expectedCount(choice, inputs.level, inputs.proficiencyBonus);
}

/** The same answer to the same choice, whatever its number. */
export function isSamePick(left: CharacterFeatureChoice, right: CharacterFeatureChoice): boolean {
  return (
    left.feature === right.feature &&
    left.choiceKey === right.choiceKey &&
    JSON.stringify(left.payload) === JSON.stringify(right.payload)
  );
}

/** A pick is numbered into the first gap, so taking one back and choosing
 *  another never counts past what the choice opens. */
function lowestFreePick(picks: readonly CharacterFeatureChoice[]): number {
  const used = new Set(picks.map((pick) => pick.pickNo));
  let free = 1;
  while (used.has(free)) free += 1;
  return free;
}

/** A pick the player cannot take back: locked here, or an invocation another
 *  chosen one needs. */
function isHeldFast(inputs: ChoiceInputs, pick: CharacterFeatureChoice): boolean {
  if ((inputs.locked ?? []).some((entry) => isSamePick(entry, pick))) return true;
  if (!('invocation' in pick.payload)) return false;
  const needed = pick.payload.invocation;
  const chosen = chosenInvocations(inputs);
  return inputs.invocations.some(
    (entry) =>
      chosen.has(entry.ref) && entry.invocationPrereqs.some((prereq) => prereq.ref === needed)
  );
}

function chosenInvocations(inputs: ChoiceInputs): Set<string> {
  const chosen = new Set<string>();
  for (const pick of inputs.choices) {
    if ('invocation' in pick.payload) chosen.add(pick.payload.invocation);
  }
  return chosen;
}

/** An invocation can ask for a class level and for other invocations. */
function invocationNeedsMet(inputs: ChoiceInputs, ref: string): boolean {
  const invocation = inputs.invocations.find((entry) => entry.ref === ref);
  if (invocation === undefined) return true;
  const chosen = chosenInvocations(inputs);
  return (
    invocation.minLevel <= inputs.level &&
    invocation.invocationPrereqs.every((prereq) => chosen.has(prereq.ref)) &&
    hasPickLeft(inputs, ref)
  );
}

/** Each copy of an invocation names something different, so one more needs
 *  something no other copy named. */
function hasPickLeft(inputs: ChoiceInputs, ref: string): boolean {
  const copies = invocationPicks(inputs.choices, ref).length;
  return openedBy(inputs, ref).every((choice) => {
    if (choice.kind === 'known_cantrip') return eligibleCantrips(inputs, choice).length > copies;
    if (choice.kind !== 'origin_feat') return true;
    const free = inputs.originFeats.filter((feat) => !inputs.excludedFeats.includes(feat.ref));
    return free.length > copies;
  });
}

function isInvocation(
  pick: CharacterFeatureChoice
): pick is CharacterFeatureChoice & { payload: { invocation: string } } {
  return 'invocation' in pick.payload;
}

/** What an invocation says and what it asks for. */
function invocationText(
  inputs: ChoiceInputs,
  ref: string,
  t: Translate
): Pick<OptionRow, 'note' | 'text'> {
  const text = inputs.invocations.find((entry) => entry.ref === ref)?.description ?? null;
  return { note: invocationNeed(inputs, ref, t), text };
}

function invocationNeed(inputs: ChoiceInputs, ref: string, t: Translate): string | null {
  const invocation = inputs.invocations.find((entry) => entry.ref === ref);
  if (invocation === undefined) return null;
  const needs = invocation.invocationPrereqs.map((prereq) => prereq.name);
  if (invocation.minLevel > 1) {
    needs.unshift(t({ key: 'creation.featureChoices.level', values: { level: invocation.minLevel } }));
  }
  for (const { cantripNeeds } of openedBy(inputs, ref)) {
    if (cantripNeeds !== undefined) needs.push(t({ key: CANTRIP_NEEDS[cantripNeeds] }));
  }
  if (needs.length === 0) return null;
  return t({ key: 'creation.featureChoices.needs', values: { needs: needs.join(', ') } });
}

const CANTRIP_NEEDS: Record<CantripNeed, MessageKey> = {
  damage: 'creation.featureChoices.damageCantrip',
  ranged_damage: 'creation.featureChoices.rangedCantrip',
  attack_damage: 'creation.featureChoices.attackCantrip',
};

/** The options of a choice the character already has. */
function heldFor(inputs: ChoiceInputs, choice: FeatureChoiceDetail): Set<string> {
  if (choice.unpreparedOnly === true) return new Set(inputs.preparedSpells);
  return heldRefs(inputs, choice.kind);
}

/** What a pick of this kind would give that the character already has. A skill
 *  that already has Expertise cannot gain it again: the Ranger's feature says
 *  "Choose one of your skill proficiencies with which you lack Expertise". */
function heldRefs(inputs: ChoiceInputs, kind: string): Set<string> {
  if (kind === 'skill') {
    const proficient = inputs.proficientSkills.filter((entry) => entry.proficient);
    return new Set(proficient.map((entry) => entry.skill));
  }
  if (kind === 'skill_or_tool') {
    return new Set([...heldRefs(inputs, 'skill'), ...heldRefs(inputs, 'tool')]);
  }
  if (kind === 'fighting_style') return new Set(inputs.heldFeats);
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
  if (choice.kind === 'known_cantrip') {
    return t({ key: 'creation.featureChoices.noCantrips' });
  }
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

/** The invocation that opens the choice names it: a book opens two. */
export function groupTitle(inputs: ChoiceInputs, choice: FeatureChoiceDetail, t: Translate): string {
  const opener = inputs.invocations.find((entry) => entry.ref === choice.invocation);
  if (opener === undefined) return choiceTitle(choice, t);
  let kind = choiceTitle(choice, t);
  if (choice.kind === 'spell' && choice.maxSpellLevel === 0) kind = t({ key: 'choice.cantrip' });
  if (choice.ritualOnly === true) kind = t({ key: 'choice.ritual' });
  return `${opener.name} · ${kind}`;
}

function eligibleCantrips(inputs: ChoiceInputs, choice: FeatureChoiceDetail): SpellChoice[] {
  return inputs.knownCantrips.filter((spell) => {
    if (!spell.dealsDamage) return false;
    if (choice.cantripNeeds === 'ranged_damage') return reaches(spell.range, 10);
    return choice.cantripNeeds !== 'attack_damage' || spell.attackRoll;
  });
}

/** A cantrip picked before and given up since stays on the list, so the pick
 *  has its name and can be taken back. */
function cantripPool(inputs: ChoiceInputs, choice: FeatureChoiceDetail): SpellChoice[] {
  const eligible = eligibleCantrips(inputs, choice);
  const picked = inputs.choices
    .filter((pick) => pick.choiceKey === choice.key)
    .flatMap((pick) => Object.values(pick.payload));
  const lost = inputs.allSpells.filter(
    (spell) => picked.includes(spell.ref) && !eligible.some((entry) => entry.ref === spell.ref)
  );
  return [...eligible, ...lost];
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
  const lists = choice.spellClasses;
  if (lists !== undefined) {
    pool = inputs.allSpells.filter((spell) => spell.classes?.some((ref) => lists.includes(ref)));
  }
  const school = choice.spellSchool;
  if (school !== undefined) pool = pool.filter((spell) => spell.school === school);
  if (choice.pool === 'spellbook') {
    pool = pool.filter((spell) => inputs.bookSpells.includes(spell.ref));
  }
  if (choice.kind === 'spellbook') pool = pool.filter((spell) => spell.level > 0);
  if (choice.ritualOnly === true) pool = pool.filter((spell) => spell.ritual);
  const min = choice.minSpellLevel ?? 0;
  const max = choice.maxSpellLevel ?? inputs.maxSpellLevel;
  return pool.filter((spell) => spell.level >= min && spell.level <= max);
}

function poolRows(inputs: ChoiceInputs, choice: FeatureChoiceDetail, t: Translate): OptionRow[] {
  if (choice.kind === 'ability') {
    return ABILITY_CODES.map((ability) => poolRow('ability', ability, ability));
  }
  if (choice.kind === 'skill_expertise') return expertiseRows(inputs, t);
  if (choice.kind === 'known_cantrip') return cantripPool(inputs, choice).map(knownCantripRow);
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
  if (choice.kind === 'skill') return skillRows(inputs, t);
  if (choice.kind === 'tool') return toolRows(inputs, t);
  if (choice.kind === 'skill_or_tool') return [...skillRows(inputs, t), ...toolRows(inputs, t)];
  if (choice.kind === 'language') {
    return inputs.languages.map((entry) =>
      poolRow('language', entry.ref, languageLabel(entry.ref, entry.name, t))
    );
  }
  if (choice.kind === 'origin_feat') return namedRows('origin_feat', inputs.originFeats);
  if (choice.kind === 'invocation') return namedRows('invocation', inputs.invocations);
  return [];
}

function knownCantripRow(spell: SpellChoice): OptionRow {
  return { ...poolRow('known_cantrip', spell.ref, spell.name), text: spell.description };
}

function skillRows(inputs: ChoiceInputs, t: Translate): OptionRow[] {
  return inputs.skills.map((entry) =>
    poolRow('skill', entry.ref, skillLabel(entry.ref, entry.name, t))
  );
}

function toolRows(inputs: ChoiceInputs, t: Translate): OptionRow[] {
  return inputs.tools.map((entry) =>
    poolRow('tool', entry.ref, toolLabel(entry.ref, entry.name, t))
  );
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
  // A skill or tool choice writes whichever of the two the option is.
  let kind = choice.kind;
  if (kind === 'skill_or_tool') kind = option.kind;
  return {
    target: option.ref ?? name,
    kind,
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
