import type { PackFeatureChoice } from '../models/ContentPack';
import type { ReviewDraft, ReviewEntry } from '../packs/review';
import type { SpellName } from './classParts';
import { squeeze } from './prose';
import { accepted } from './proposals';
import { known } from './selfCheck';
import type { DraftNote } from './types';
import { ABILITIES, DAMAGE, SKILLS, type Part } from './wordings';

/** What a small model makes of a sentence no wording takes. It only proposes:
 *  the player accepts or rejects, and an answer that says more than the
 *  sentence does is thrown away. */

export interface Answer { kind: string; numbers: number[]; words: string[] }
export type Ask = (sentence: string) => Promise<Answer>;

interface Sentence {
  text: string;
  numbers: number[];
  words: string[];
  spells: SpellName[];
}

interface Kind {
  means: string;
  /** A word the sentence must hold for the answer to be about it. */
  needs?: RegExp;
  /** A change that always holds, so one under a condition is not it. */
  lasting?: true;
  /** Undefined where the answer does not hold together. */
  part(said: Sentence): Part | undefined;
}

const GIVE_UP_AFTER = 3;
const COUNT_WORDS = ['one', 'two', 'three', 'four', 'five', 'six'];
/** What makes a change hold only sometimes, or take something away. */
const CONDITION = /\b(while|when|whenever|if|unless|until|during|against|once|level \d+|reduced?|reduces|decreases?|loses?|penalty|can't|cannot|for (\d+|a|an|one) (round|turn|minute|hour)s?)\b/i;
/** Two conditions a sheet does keep: armour worn, and each level gained. */
const KEPT_CONDITIONS = /while (you're|you are) wearing [^,.]*armor|whenever you gain a level/gi;
const CLASSES = ['bard', 'cleric', 'druid', 'sorcerer', 'warlock', 'wizard'];
const SENSES = ['darkvision', 'truesight', 'tremorsense', 'magicaldarkness'] as const;
const DAMAGE_TYPES = DAMAGE.split('|');

/** A sheet keeps limited uses and actions, which the model has no kind for,
 *  so a sentence that speaks of one is never proposed as doing nothing. */
const USE_OR_ACTION = /\b(bonus action|magic action|as a reaction|take a reaction|long rest|short rest|hit points?|number of times|once you use|again until|spend \d)/i;

/** A pick from one of several lists has no single list to keep. */
function offersSeveral(text: string): boolean {
  return CLASSES.filter((name) => new RegExp(`\\b${name}\\b`, 'i').test(text)).length > 1;
}

/** A number counts only where the sentence writes it, in digits or as a count. */
function written(text: string, value: number): boolean {
  const word = COUNT_WORDS[value - 1];
  return new RegExp(`(^|\\D)${value}(\\D|$)`).test(text)
    || (word !== undefined && new RegExp(`\\b${word}\\b`, 'i').test(text));
}

const plain = (word: string) => squeeze(word).replace(/[^a-z]/g, '');

/** The words, where each is one of `allowed` and stands in the sentence. */
function named(said: Sentence, allowed: readonly string[]): string[] | undefined {
  const sentence = plain(said.text);
  const found = said.words.map((word) => allowed.find((one) => plain(one) === word));
  if (found.length === 0 || found.some((one) => !one || !sentence.includes(plain(one)))) {
    return undefined;
  }
  return found as string[];
}

function counted(build: (value: number) => Part): Kind['part'] {
  return ({ numbers: [value] }) => (value === undefined ? undefined : build(value));
}

const plus = (part: Part) => () => part;

function choice(one: PackFeatureChoice): Part {
  return { choice: one };
}

function nothing({ text }: Sentence): Part | undefined {
  if (USE_OR_ACTION.test(text)) {
    return undefined;
  }
  return {};
}

function sense(said: Sentence): Part | undefined {
  const [kind] = said.words;
  const found = SENSES.find((one) => one === kind);
  const range = said.numbers[0];
  const sentence = plain(said.text);
  const [first, second] = found === 'magicaldarkness' ? ['magical', 'darkness'] : [found ?? '', ''];
  if (!found || range === undefined || !sentence.includes(first) || !sentence.includes(second)) {
    return undefined;
  }
  const stored = found === 'magicaldarkness' ? 'magical_darkness' : found;
  return { effect: { senses: [{ kind: stored, rangeFeet: range }] } };
}

function abilityIncrease(said: Sentence): Part | undefined {
  const [amount, cap] = said.numbers;
  const abilities = said.words.map((word) => ABILITIES[word]);
  const sentence = plain(said.text);
  const anyOne = said.words.length === Object.keys(ABILITIES).length && sentence.includes('abilityscore');
  if (amount === undefined || cap === undefined || said.words.length === 0
    || !said.words.every((word) => word in ABILITIES && (anyOne || sentence.includes(word)))) {
    return undefined;
  }
  const options = abilities.map((ability) => ({ ability }));
  return choice({ key: 'ability', kind: 'ability', choose: 1, options, abilityBonus: amount, abilityMax: cap });
}

function skillChoice(said: Sentence): Part | undefined {
  const count = said.numbers[0] ?? (/\b(a|one) skill\b/i.test(said.text) ? 1 : undefined);
  if (count === undefined) {
    return undefined;
  }
  if (said.words.length === 0) {
    return choice({ key: 'skill', kind: 'skill', choose: count });
  }
  const skills = named(said, SKILLS);
  return skills && choice({
    key: 'skill', kind: 'skill', choose: count, options: skills.map((skill) => ({ skill: `srd-5.2.1/${skill}` })),
  });
}

function spellCast(said: Sentence, interval: 'at_will' | 'long_rest'): Part | undefined {
  const spell = said.spells.find(({ name }) => plain(name) === said.words[0]);
  if (!spell || !plain(said.text).includes(plain(spell.name))) {
    return undefined;
  }
  if (interval === 'long_rest') {
    return { free: { spell: spell.ref, interval }, pool: true };
  }
  return { free: { spell: spell.ref, interval } };
}

const KINDS: Record<string, Kind> = {
  none: { means: 'the sentence changes nothing that is written on the sheet', part: nothing },
  other: { means: 'changes the sheet in a way no kind below says: a proficiency or training, a spell known or prepared, a new action or reaction, limited uses, a pick between options',
    part: () => undefined },
  speed_bonus: { lasting: true, means: 'walking Speed goes up; numbers: [feet]',
    part: counted((feet) => ({ effect: { speeds: [{ kind: 'walk', speedDelta: feet }] } })) },
  swim_speed: { lasting: true, needs: /swim/i, means: 'gains a Swim Speed equal to Speed',
    part: plus({ effect: { speeds: [{ kind: 'swim', speedDelta: 0 }] } }) },
  sense: { lasting: true, means: 'gains a sense; numbers: [feet]; words: [darkvision|truesight|tremorsense|magical_darkness]', part: sense },
  resistance: { lasting: true, needs: /resist/i, means: 'Resistance to a damage type; words: [type]', part: (said) => {
    const types = named(said, DAMAGE_TYPES);
    return types && { effect: { damageModifiers: types.map((damageType) => ({ damageType, relation: 'resistant' as const })) } };
  } },
  save_advantage: { lasting: true, needs: /advantage/i, means: 'Advantage on saving throws of abilities; words: abilities', part: (said) => {
    const abilities = named(said, Object.keys(ABILITIES));
    return abilities && { effect: { rollModifiers:
      abilities.map((one) => ({ scope: 'save' as const, kind: 'advantage' as const, ability: ABILITIES[one]! })) } };
  } },
  initiative_proficiency: { means: 'adds Proficiency Bonus to Initiative',
    part: plus({ effect: { rollModifiers: [{ scope: 'initiative', kind: 'proficiency' }] } }) },
  attack_bonus: { lasting: true, means: 'bonus to ranged weapon attack rolls; numbers: [bonus]', part: counted((amount) =>
    ({ effect: { rollModifiers: [{ scope: 'weapon_attack', kind: 'flat', amount, weaponRange: 'ranged' }] } })) },
  armor_class_bonus: { lasting: true, means: 'bonus to Armor Class; numbers: [bonus]', part: (said) => counted((base) =>
    ({ effect: { armourClass: { kind: 'bonus', base, ...(/wearing[^.]*armor/i.test(said.text) && { requiresArmour: true }) } } }))(said) },
  hp_per_level: { lasting: true, means: 'Hit Point maximum grows each level; numbers: [amount per level]',
    part: counted((amount) => ({ effect: { hpMaxPerLevel: amount } })) },
  reroll_ones: { means: 'may reroll a 1 on a d20', part: plus({ effect: { traits: [{ kind: 'reroll_ones' }] } }) },
  inspiration_on_long_rest: { means: 'gains Heroic Inspiration after a Long Rest',
    part: plus({ effect: { traits: [{ kind: 'long_rest_inspiration' }] } }) },
  concentration_advantage: { means: 'Advantage on saves to keep Concentration',
    part: plus({ effect: { traits: [{ kind: 'concentration_advantage' }] } }) },
  pact_weapon_attacks: { means: 'number of attacks with the pact weapon; numbers: [attacks]',
    part: counted((amount) => ({ effect: { traits: [{ kind: 'pact_weapon_attacks', amount }] } })) },
  spell_slot_recall: { means: 'a spent spell slot may be kept on a die roll',
    part: plus({ effect: { traits: [{ kind: 'spell_recall' }] } }) },
  two_weapon_modifier: { means: 'adds ability modifier to the extra Light weapon attack',
    part: plus({ effect: { weaponStyle: { offHandModifier: true } } }) },
  two_handed_minimum: { means: 'low damage dice count as a higher number; numbers: [minimum]',
    part: counted((minimum) => ({ effect: { weaponStyle: { twoHandedMinimum: minimum } } })) },
  weapon_damage_twice: { means: 'roll weapon damage twice and use either',
    part: plus({ effect: { rollModifiers: [{ scope: 'weapon_damage', kind: 'reroll_higher', limit: 'turn' }] } }) },
  ability_increase: { lasting: true, means: 'raise one ability score; numbers: [amount, maximum]; words: allowed abilities', part: abilityIncrease },
  skill_choice: { lasting: true, means: 'proficiency in a skill of choice; numbers: [how many]; words: the named skills, or empty for any',
    part: skillChoice },
  origin_feat_choice: { lasting: true, means: 'gains an Origin feat of choice',
    part: plus(choice({ key: 'origin-feat', kind: 'origin_feat', choose: 1 })) },
  skill_or_tool_choice: { lasting: true, means: 'proficiency in skills or tools of choice; numbers: [how many]',
    part: counted((count) => choice({ key: 'proficiencies', kind: 'skill_or_tool', choose: count })) },
  cantrip_choice: { means: 'learns cantrips of choice from a class list; numbers: [how many]; words: [class]', part: (said) => {
    const [list] = named(said, CLASSES) ?? [];
    const count = said.numbers[0];
    if (!list || count === undefined || offersSeveral(said.text)) {
      return undefined;
    }
    return choice({ key: 'cantrips', kind: 'spell', choose: count, spellClass: `srd-5.2.1/${list}`,
      minSpellLevel: 0, maxSpellLevel: 0 });
  } },
  cast_without_slot: { means: 'casts a named spell at will without a spell slot; words: [spell name]',
    part: (said) => spellCast(said, 'at_will') },
  cast_once_per_long_rest: { means: 'casts a named spell once without a slot per Long Rest; words: [spell name]',
    part: (said) => spellCast(said, 'long_rest') },
  cast_as_bonus_action: { means: 'a spell is cast as a Bonus Action', part: plus({ cast: { activation: 'bonus_action' } }) },
  cast_without_components: { means: 'a spell is cast without components', part: plus({ cast: { components: 'none' } }) },
  cast_save_disadvantage: { means: 'a target has Disadvantage on the save', part: plus({ cast: { saveMode: 'disadvantage' } }) },
  cast_double_range: { means: 'range is doubled', part: plus({ cast: { rangeMultiplier: 2 } }) },
  cast_double_duration: { means: 'duration is doubled', part: plus({ cast: { durationMultiplier: 2 } }) },
  cast_extra_target: { means: 'one more creature is targeted', part: plus({ cast: { targets: 2 } }) },
  cast_change_damage_type: { means: 'damage type is changed; words: the types', part: (said) => {
    const damageTypes = named(said, DAMAGE_TYPES);
    return damageTypes && { cast: { damageTypes } };
  } },
};

export const SUGGEST_SYSTEM = `You read one sentence of tabletop rules and say what it changes on a character sheet.
Only lasting changes and picks count. Anything about what happens during play, in some situation or for some time, is "none".
Copy numbers exactly from the sentence. Answer "other" whenever you are not sure.
Kinds:
${Object.entries(KINDS).map(([kind, { means }]) => `- ${kind}: ${means}`).join('\n')}`;

export const SUGGEST_SCHEMA = {
  type: 'object',
  required: ['kind', 'numbers', 'words'],
  properties: {
    kind: { enum: Object.keys(KINDS) },
    numbers: { type: 'array', items: { type: 'integer' }, maxItems: 3 },
    words: { type: 'array', items: { type: 'string' }, maxItems: 6 },
  },
};

export function proposalFrom(sentence: string, answer: Answer, spells: SpellName[]): Part | undefined {
  const kind = KINDS[answer.kind];
  if (!kind || !answer.numbers.every((value) => written(sentence, value))) {
    return undefined;
  }
  if ((kind.needs && !kind.needs.test(sentence)) || (kind.lasting && CONDITION.test(sentence.replace(KEPT_CONDITIONS, '')))) {
    return undefined;
  }
  return kind.part({ text: sentence, spells, numbers: answer.numbers, words: answer.words.map(plain) });
}

/** The draft with a proposal on each doubt the model could read. */
export async function suggested(
  draft: ReviewDraft, ask: Ask, spells: SpellName[], tick: (done: number, total: number) => void,
): Promise<ReviewDraft> {
  const own = draft.entries.filter((one) => one.kind === 'spells')
    .map(({ entry }) => ({ name: entry.name, ref: entry.key }));
  const all = [...spells, ...own];
  const total = draft.entries.reduce((sum, one) => sum + one.notes.filter((note) => askable(one, note)).length, 0);
  let done = 0;
  let failed = 0;
  // A model that keeps failing is left alone, and the doubts stay.
  const asked: Ask = async (sentence) => {
    if (failed >= GIVE_UP_AFTER) {
      throw new Error('the suggestion model stopped answering');
    }
    try {
      const answer = await ask(sentence);
      failed = 0;
      return answer;
    } catch (error) {
      failed++;
      throw error;
    }
  };
  const entries: ReviewEntry[] = [];
  for (const entry of draft.entries) {
    let made = entry;
    /** The entry with every proposal so far taken, so each offered one still can be. */
    let trial = entry;
    for (const [index, note] of entry.notes.entries()) {
      if (!askable(entry, note)) {
        continue;
      }
      tick(done, total);
      const proposal = await proposalFor(note.sentence!, asked, all);
      const tried = proposal && accepted(withProposal(trial, trial.notes.indexOf(note), proposal), trial.notes.indexOf(note));
      if (proposal && tried) {
        trial = tried;
        made = naming(withProposal(made, index, proposal), proposal, all);
      }
      done++;
    }
    entries.push(made);
  }
  tick(done, total);
  return { ...draft, entries };
}

/** A repeated key means the entry's traits cannot be told apart. */
function askable(entry: ReviewEntry, note: DraftNote): boolean {
  const kinds = ['species', 'feats', 'invocations', 'metamagics'];
  return kinds.includes(entry.kind) && note.kind === 'unmapped-mechanic' && note.sentence !== undefined
    && !known(note.sentence) && !entry.notes.some((one) => one.kind === 'duplicate-key');
}

/** A question that fails, or an answer of no known shape, leaves the doubt. */
async function proposalFor(sentence: string, ask: Ask, spells: SpellName[]): Promise<Part | undefined> {
  try {
    return proposalFrom(sentence, await ask(sentence), spells);
  } catch {
    return undefined;
  }
}

function withProposal(entry: ReviewEntry, index: number, proposal: Part): ReviewEntry {
  return { ...entry, notes: entry.notes.map((note, i) => (i === index ? { ...note, proposal } : note)) };
}

/** Keeps the name of a proposed spell, for judging the entry again. */
function naming(entry: ReviewEntry, { free }: Part, spells: SpellName[]): ReviewEntry {
  const cast = spells.filter(({ ref }) => ref === free?.spell);
  if (cast.length === 0) {
    return entry;
  }
  return { ...entry, spells: [...(entry.spells ?? []), ...cast] };
}
