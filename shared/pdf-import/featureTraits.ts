import type { AbilityCode, PackEffect, PackFeature, PackFeatureChoice } from '../models/ContentPack';
import type { TableColumn } from './classTable';
import { plainText } from './featureUses';
import { squeeze } from './prose';

/** What a feature changes on its owner's sheet for good, and the picks it
 *  opens. What it does to others, or for a while, stays text. */

export interface FeatureTraits {
  effects?: PackEffect[];
  choices?: PackFeatureChoice[];
  /** A sentence changes the sheet in a way this could not read. */
  unread: boolean;
}

/** What the class around a feature lends to its picks. */
export interface TraitContext { skills: string[]; classSkills: string[]; columns: TableColumn[] }

type Change = Partial<Omit<PackEffect, 'key' | 'name' | 'baseValue'>>;

const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};
const ABILITY = Object.keys(ABILITIES).join('|');
const COUNTS: Record<string, number> = { one: 1, another: 1, two: 2, three: 3, four: 4 };
const COUNT = Object.keys(COUNTS).join('|');

/** Armour the sheet knows about, so no condition the player has to watch. */
const UNARMOURED = /whileyouaren'twearing(any|heavy)?armor(orwieldingashield)?,?/;
const NO_SHIELD = /wieldingashield/;
/** Whatever holds only at times is not a lasting change. */
const AT_TIMES = /while|until|when|unless|duration|during|instead/;

/** Each reads one whole sentence, from the change to its full stop. */
const CHANGES: [RegExp, (found: RegExpExecArray, sentence: string, feature: PackFeature) => Change | undefined][] = [
  [new RegExp(`yourbasearmorclassequals10plusyour(${ABILITY})and(${ABILITY})modifiers$`), (found, sentence) => ({
    armourClass: {
      kind: 'formula', base: 10, abilities: [ABILITIES[found[1]!]!, ABILITIES[found[2]!]!],
      ...(NO_SHIELD.test(sentence) && { requiresNoShield: true }),
    },
  })],
  [/yourspeedincreasesby(\d+)feet$/, (found) => ({ speeds: [{ kind: 'walk', speedDelta: Number(found[1]) }] })],
  [/youalsohaveaclimbspeedandaswimspeedequaltoyourspeed$/, () =>
    ({ speeds: [{ kind: 'climb', speedDelta: 0 }, { kind: 'swim', speedDelta: 0 }] })],
  [/criticalhitonarollof(18|19)(?:-20|–20|or20)onthed20$/, (found) => ({ crit: { threshold: Number(found[1]) } })],
  [/youhaveadvantageoninitiativerolls$/, () => ({ rollModifiers: [{ scope: 'initiative', kind: 'advantage' }] })],
  [new RegExp(`yougainproficiencyin(${ABILITY})(?:and(${ABILITY}))?savingthrows$`), (found) => ({
    saveProficiencies: [found[1], found[2]].filter((one) => one !== undefined).map((one) => ABILITIES[one]!),
  })],
  [/grantyouproficiencyinallsavingthrows$/, () => ({ saveProficiencies: Object.values(ABILITIES) })],
  [/(?:grants?you|youhave|yougain)(darkvision|blindsight|tremorsense|truesight)witharangeof(\d+)feet$/, (found) =>
    ({ senses: [{ kind: found[1] as 'darkvision', rangeFeet: Number(found[2]) }] })],
  [/youcantakethe([a-z]+?)actionasabonusaction$/, (found) => actionOverrides(found[1]!)],
  [/takeoneofthefollowingactionsasabonusaction:([a-z,]+)$/, (found) => actionOverrides(found[1]!)],
  [/yourhitpointmaximumincreasesby(\d+),anditincreasesby(\d+)wheneveryougainanother\w+level$/, (found, _, feature) => {
    if (Number(found[1]) !== feature.level! * Number(found[2])) {
      return undefined;
    }
    return { hpMaxPerLevel: Number(found[2]) };
  }],
];
const ACTIONS = ['dash', 'disengage', 'dodge', 'hide', 'utilize', 'search', 'study', 'help'];

/** The words of a sentence that changes the sheet, however it does so. */
const LASTING = new RegExp([
  'yougain(proficiency|expertise)', 'expertisein', 'youhave(proficiency|expertise)in', 'proficiencyin[^.]*savingthrows', 'trainingwith',
  'armorclass', `bonusto(?!yourattack)`, 'speedincreases', '(fly|climb|swim)speed', 'speedequalto',
  'youhave(resistance|immunity)', 'yougain(resistance|immunity)', 'youandyour[^.]*(resistance|immunity)', 'resistanceto', 'immunityto',
  'hitpointmaximum', 'darkvision', 'blindsight', 'truesight', 'tremorsense', 'criticalhitona',
  'youhaveadvantageon', 'halfyourproficiencybonus', '(learn|know)[^.]*(language|cantrip|spell|thieves)', 'languagesofyourchoice',
  'spellinyourspellbook', 'followingactionsasabonusaction', 'asabonusaction,youcan(do|take)oneofthefollowing',
  'dedicatedyourself', 'yougain[^.]*ofyourchoice', 'optionsofyourchoice', 'chooseone[^.]*(option|type|skill)', 'masteryproperties',
  'attunedto', 'scoreincreases', 'chooseany[^.]*spell', '(recover|regain)[^.]*spellslots',
  '(dash|disengage|dodge|hide)[^.]*asabonusaction',
  '(halve|reduce)[^.]*damage', 'you(can)?reroll', '(you|to)(can)?regain[^.]*hitpoints', 'usethenewroll', 'additionalaction',
].join('|'));
/** A sentence only about a pick already read. */
const ABOUT_PICKS = /arerecommendedif|yougainexpertiseinth(ose|at)skills?$|youhaveexpertiseinthechosenskill$|^expertise$|youcanuseashieldandstillgainthisbenefit$/;

export function readTraits(feature: PackFeature, context: TraitContext): FeatureTraits {
  const text = plainText(feature);
  const choices = readChoices(text, feature, context);
  const change: Change = {};
  let unread = false;
  for (const sentence of text.split(/\.|\*\*/).filter((one) => !isPick(one, choices) && !ABOUT_PICKS.test(one))) {
    const read = readChange(sentence, feature);
    if (read) {
      merge(change, read);
    } else if (/^thisbonusincreaseswhen/.test(sentence)) {
      unread = !withLevels(change, feature, context.columns) || unread;
    } else if (changesSheet(sentence, feature)) {
      unread = true;
    }
  }
  return {
    ...(Object.keys(change).length > 0
      && { effects: [{ key: `${feature.key}-effect`, name: feature.name, baseValue: 0, ...change }] }),
    ...(choices.length > 0 && { choices }),
    unread,
  };
}

/** What costs a use each time is tracked by the use. */
function changesSheet(sentence: string, { grantedSpells }: PackFeature): boolean {
  if (grantedSpells === undefined && /spells?[^.]*prepared/.test(sentence)) {
    return true;
  }
  return LASTING.test(sentence) && !/expend1/.test(sentence);
}

function readChange(sentence: string, feature: PackFeature): Change | undefined {
  const plain = sentence.replace(UNARMOURED, '');
  for (const [says, read] of CHANGES) {
    const found = says.exec(plain);
    if (found && !AT_TIMES.test(plain.replace(/wheneveryougainanother\w+level$/, ''))) {
      return read(found, sentence, feature);
    }
  }
  return undefined;
}

/** Two sentences may each change a speed or an action, and nothing else. */
function merge(change: Change, read: Change): void {
  const speeds = [...(change.speeds ?? []), ...(read.speeds ?? [])];
  const actions = [...(change.actionOverrides ?? []), ...(read.actionOverrides ?? [])];
  Object.assign(change, read, speeds.length > 0 && { speeds }, actions.length > 0 && { actionOverrides: actions });
}

function actionOverrides(list: string): Change | undefined {
  const actions = list.split(/,or|,|or(?=[a-z]+$)/).filter(Boolean);
  if (actions.some((action) => !ACTIONS.includes(action))) {
    return undefined;
  }
  return { actionOverrides: actions.map((action) => ({ action, activation: 'bonus_action' })) };
}

/** A bonus to speed that grows by the level table. */
function withLevels(change: Change, feature: PackFeature, columns: TableColumn[]): boolean {
  const [walk] = change.speeds ?? [];
  const column = columns.find((one) => squeeze(one.name) === squeeze(feature.name));
  if (!walk || !column) {
    return false;
  }
  const rows = column.values.map((value, i) => ({ level: i + 1, speedDelta: Number(/\d+/.exec(value)?.[0] ?? NaN) }))
    .filter(({ level }) => level >= feature.level!);
  if (rows[0]?.speedDelta !== walk.speedDelta || rows.some(({ speedDelta }, i) => !(speedDelta >= (rows[i - 1]?.speedDelta ?? 0)))) {
    return false;
  }
  walk.byLevel = rows.filter(({ speedDelta }, i) => speedDelta !== rows[i - 1]?.speedDelta);
  walk.speedDelta = 0;
  return true;
}

const STARTING_SPELLS = /startswithsixlevel1\w+spellsofyourchoice/;
const MORE_SPELLS = /wheneveryougaina\w+levelafter1,addtwo\w+spellsofyourchoicetoyourspellbook/;

/** The spells a spellbook starts with, and those each level adds. */
export function readSpellbook(feature: PackFeature): FeatureTraits {
  const text = plainText(feature);
  if (squeeze(feature.name) !== 'spellcasting' || !/yourspellbook/.test(text)) {
    return { unread: false };
  }
  if (!STARTING_SPELLS.test(text) || !MORE_SPELLS.test(text)) {
    return { unread: true };
  }
  const counts = Array.from({ length: 20 }, (_, i) => ({ level: i + 1, count: 6 + 2 * i }));
  return { choices: [{ key: 'spellbook', kind: 'spellbook', choose: 6, counts }], unread: false };
}

const EXPERTISE = new RegExp(`yougainexpertise(?:\\(see[^)]*\\))?in(${COUNT})ofyourskillproficienciesofyourchoice`);
const MORE_EXPERTISE = new RegExp(`at\\w+level(\\d+),yougainexpertisein(${COUNT})moreofyourskillproficiencies`);
const LACKED_EXPERTISE = new RegExp(`choose(${COUNT})ofyourskillproficiencieswithwhichyoulackexpertise`);
const LISTED_EXPERTISE = /chooseoneofthefollowingskillsinwhichyouhaveproficiency:([a-z,]+)/;
const CLASS_SKILL = new RegExp(`yougainproficiencyin(${COUNT})skills?ofyourchoicefromtheskilllistavailableto\\w+atlevel1$`);
const LANGUAGES = new RegExp(`^youknow(${COUNT})languagesofyourchoice`);
const PICKS = [EXPERTISE, MORE_EXPERTISE, LACKED_EXPERTISE, LISTED_EXPERTISE, CLASS_SKILL, LANGUAGES];

function isPick(sentence: string, choices: PackFeatureChoice[]): boolean {
  return choices.length > 0 && PICKS.some((says) => says.test(sentence));
}

function readChoices(text: string, feature: PackFeature, { skills, classSkills }: TraitContext): PackFeatureChoice[] {
  const sentences = text.split(/\.|\*\*/);
  const find = (says: RegExp) => sentences.map((one) => says.exec(one)).find((found) => found !== null);
  const choices: PackFeatureChoice[] = [];
  const first = find(EXPERTISE) ?? find(LACKED_EXPERTISE);
  if (first) {
    const more = find(MORE_EXPERTISE);
    const choose = COUNTS[first[1]!]!;
    choices.push({
      key: 'expertise', kind: 'skill_expertise', choose,
      ...(more && { counts: [{ level: feature.level!, count: choose }, { level: Number(more[1]), count: choose + COUNTS[more[2]!]! }] }),
    });
  }
  const listed = find(LISTED_EXPERTISE)?.[1]!;
  if (listed) {
    const options = skills.filter((skill) => new RegExp(`(^|,|,or)${skill.replace(/-/g, '')}(,|$)`).test(listed));
    if (options.length === listed.split(',').length) {
      choices.push({ key: 'expertise', kind: 'skill_expertise', choose: 1, options: options.map((skill) => ({ skill: `srd-5.2.1/${skill}` })) });
    }
  }
  const classSkill = find(CLASS_SKILL);
  if (classSkill && classSkills.length > 0) {
    choices.push({ key: 'skill', kind: 'skill', choose: COUNTS[classSkill[1]!]!, options: classSkills.map((skill) => ({ skill })) });
  }
  const languages = find(LANGUAGES);
  if (languages) {
    choices.push({ key: 'language', kind: 'language', choose: COUNTS[languages[1]!]! });
  }
  return choices;
}
