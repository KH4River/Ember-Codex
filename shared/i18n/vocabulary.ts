import type { MessageKey } from './en';
import type { SpellSchool } from '../models/ContentPack';
import { EN } from './en';
import { translate, type MessageRef } from './messages';

type Translate = (message: MessageRef) => string;

/**
 * The rules vocabulary the bundled packs ship. The names are fixed by the
 * system, not by the adventure, so the app translates them; a pack that uses
 * one of these slugs gets that translation, and any other slug keeps the name
 * the pack gave it.
 */

const ABILITY_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  STR: 'ability.STR',
  DEX: 'ability.DEX',
  CON: 'ability.CON',
  INT: 'ability.INT',
  WIS: 'ability.WIS',
  CHA: 'ability.CHA',
};

const ABILITY_SHORT_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  STR: 'ability.short.STR',
  DEX: 'ability.short.DEX',
  CON: 'ability.short.CON',
  INT: 'ability.short.INT',
  WIS: 'ability.short.WIS',
  CHA: 'ability.short.CHA',
};

const SKILL_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  acrobatics: 'skill.acrobatics',
  'animal-handling': 'skill.animal-handling',
  arcana: 'skill.arcana',
  athletics: 'skill.athletics',
  deception: 'skill.deception',
  history: 'skill.history',
  insight: 'skill.insight',
  intimidation: 'skill.intimidation',
  investigation: 'skill.investigation',
  medicine: 'skill.medicine',
  nature: 'skill.nature',
  perception: 'skill.perception',
  performance: 'skill.performance',
  persuasion: 'skill.persuasion',
  religion: 'skill.religion',
  'sleight-of-hand': 'skill.sleight-of-hand',
  stealth: 'skill.stealth',
  survival: 'skill.survival',
};

const TOOL_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  'alchemists-supplies': 'tool.alchemists-supplies',
  bagpipes: 'tool.bagpipes',
  'brewers-supplies': 'tool.brewers-supplies',
  'calligraphers-supplies': 'tool.calligraphers-supplies',
  'carpenters-tools': 'tool.carpenters-tools',
  'cartographer-tools': 'tool.cartographer-tools',
  'cobblers-tools': 'tool.cobblers-tools',
  'cooks-utensils': 'tool.cooks-utensils',
  dice: 'tool.dice',
  'disguise-kit': 'tool.disguise-kit',
  dragonchess: 'tool.dragonchess',
  drum: 'tool.drum',
  dulcimer: 'tool.dulcimer',
  flute: 'tool.flute',
  'forgery-kit': 'tool.forgery-kit',
  'glassblowers-tools': 'tool.glassblowers-tools',
  'herbalism-kit': 'tool.herbalism-kit',
  horn: 'tool.horn',
  'jewelers-tools': 'tool.jewelers-tools',
  'leatherworkers-tools': 'tool.leatherworkers-tools',
  lute: 'tool.lute',
  lyre: 'tool.lyre',
  'masons-tools': 'tool.masons-tools',
  'navigators-tools': 'tool.navigators-tools',
  'painters-supplies': 'tool.painters-supplies',
  'pan-flute': 'tool.pan-flute',
  'playing-cards': 'tool.playing-cards',
  'poisoners-kit': 'tool.poisoners-kit',
  'potters-tools': 'tool.potters-tools',
  shawm: 'tool.shawm',
  'smiths-tools': 'tool.smiths-tools',
  'thieves-tools': 'tool.thieves-tools',
  'three-dragon-ante': 'tool.three-dragon-ante',
  'tinkers-tools': 'tool.tinkers-tools',
  viol: 'tool.viol',
  'weavers-tools': 'tool.weavers-tools',
  'woodcarvers-tools': 'tool.woodcarvers-tools',
};

const CONDITION_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  blinded: 'condition.blinded',
  charmed: 'condition.charmed',
  deafened: 'condition.deafened',
  exhaustion: 'condition.exhaustion',
  frightened: 'condition.frightened',
  grappled: 'condition.grappled',
  incapacitated: 'condition.incapacitated',
  invisible: 'condition.invisible',
  paralyzed: 'condition.paralyzed',
  petrified: 'condition.petrified',
  poisoned: 'condition.poisoned',
  prone: 'condition.prone',
  restrained: 'condition.restrained',
  stunned: 'condition.stunned',
  unconscious: 'condition.unconscious',
};

const CONDITION_TEXTS: Readonly<Record<string, MessageKey | undefined>> = {
  blinded: 'condition.text.blinded',
  charmed: 'condition.text.charmed',
  deafened: 'condition.text.deafened',
  exhaustion: 'condition.text.exhaustion',
  frightened: 'condition.text.frightened',
  grappled: 'condition.text.grappled',
  incapacitated: 'condition.text.incapacitated',
  invisible: 'condition.text.invisible',
  paralyzed: 'condition.text.paralyzed',
  petrified: 'condition.text.petrified',
  poisoned: 'condition.text.poisoned',
  prone: 'condition.text.prone',
  restrained: 'condition.text.restrained',
  stunned: 'condition.text.stunned',
  unconscious: 'condition.text.unconscious',
};

const LANGUAGE_NAMES: Readonly<Record<string, MessageKey | undefined>> = {
  abyssal: 'language.abyssal',
  celestial: 'language.celestial',
  common: 'language.common',
  'common-sign-language': 'language.common-sign-language',
  'deep-speech': 'language.deep-speech',
  draconic: 'language.draconic',
  druidic: 'language.druidic',
  dwarvish: 'language.dwarvish',
  elvish: 'language.elvish',
  giant: 'language.giant',
  gnomish: 'language.gnomish',
  goblin: 'language.goblin',
  halfling: 'language.halfling',
  infernal: 'language.infernal',
  orc: 'language.orc',
  primordial: 'language.primordial',
  sylvan: 'language.sylvan',
  'thieves-cant': 'language.thieves-cant',
  undercommon: 'language.undercommon',
};

/** The last path segment of a ref: `srd-5.2.1/stealth` -> `stealth`. */
function slugOf(ref: string): string {
  const slash = ref.lastIndexOf('/');
  if (slash === -1) return ref;
  return ref.slice(slash + 1);
}

function label(
  names: Readonly<Record<string, MessageKey | undefined>>,
  ref: string,
  fallback: string,
  t: Translate,
): string {
  const key = names[slugOf(ref)];
  if (key === undefined) return fallback;
  // A row whose text no longer matches the English source name has been renamed
  // by a pack or by a translation file. That text wins; the catalogue is only
  // the default for the bundled vocabulary.
  if (fallback !== translate(EN, { key })) return fallback;
  return t({ key });
}

/** Abilities are closed vocabulary, so the catalogue always names them; unlike
 *  a skill or tool, a pack cannot rename one. */
export function abilityLabel(code: string, fallback: string, t: Translate): string {
  const key = ABILITY_NAMES[code];
  return key === undefined ? fallback : t({ key });
}

export function abilityShortLabel(code: string, fallback: string, t: Translate): string {
  const key = ABILITY_SHORT_NAMES[code];
  return key === undefined ? fallback : t({ key });
}

export function skillLabel(ref: string, fallback: string, t: Translate): string {
  return label(SKILL_NAMES, ref, fallback, t);
}

export function toolLabel(ref: string, fallback: string, t: Translate): string {
  return label(TOOL_NAMES, ref, fallback, t);
}

export function languageLabel(ref: string, fallback: string, t: Translate): string {
  return label(LANGUAGE_NAMES, ref, fallback, t);
}

export function conditionLabel(ref: string, fallback: string, t: Translate): string {
  return label(CONDITION_NAMES, ref, fallback, t);
}

/** What a standard condition does. */
export function conditionText(ref: string, fallback: string, t: Translate): string {
  return label(CONDITION_TEXTS, ref, fallback, t);
}

const SCHOOL_LABELS: Record<SpellSchool, MessageKey> = {
  abjuration: 'school.abjuration',
  conjuration: 'school.conjuration',
  divination: 'school.divination',
  enchantment: 'school.enchantment',
  evocation: 'school.evocation',
  illusion: 'school.illusion',
  necromancy: 'school.necromancy',
  transmutation: 'school.transmutation',
};

export function schoolLabel(school: SpellSchool, t: Translate): string {
  return t({ key: SCHOOL_LABELS[school] });
}
