import type { AbilityCode, PackFeature } from '../models/ContentPack';
import type { PackResource, PackResourceRecovery } from '../models/Sheet';
import type { TableColumn } from './classTable';
import { squeeze } from './prose';

/** How often a feature can be used, and the rest that brings its uses back. */

export interface FeatureUses {
  resource?: PackResource;
  /** The sentences that limit it in a way this could not read. */
  open: string[];
  /** The level table's column the uses were counted from. */
  column?: string;
}

const NUMBERS: Record<string, number> = {
  once: 1, twice: 2, threetimes: 3, fourtimes: 4, fivetimes: 5, sixtimes: 6,
};
const TIMES = Object.keys(NUMBERS).join('|');
const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};

/** A sentence that limits a feature, however it goes on. */
const LIMIT = /expendeduse|expended\w*points|again(until|unless)|before(youcan|youdo|you)[^.]*(again|thisway)|abilityto[^.]*whenyoufinish|replenishes|numberoftimes|regainall|restoreyouruse/;
/** "Once you use this feature, you can't use it again until …" */
const ONCE = /can't(?:use(?:it|thisfeature|thisbenefit)|doso|cast\w*)[^.]*?againuntilyoufinish(?<rest>[^.]*?rests?)|(?:must|have to)finish(?<before>[^.]*?rest)before|regaintheabilityto[^.]*whenyoufinish(?<back>[^.]*?rest)/;
const REGAIN_ONE = /regainone(?:ofits)?expendedusewhenyoufinishashortrest|regainoneofitsexpendeduseswhenyoufinishashortrest/;
const REGAIN_ALL = /regainall(?:ofits|ofyour|your)?expended(?:uses(?:ofit|ofthis(?:ability|feature))?|\w*?points)(?:whenyoufinish(?<rest>[^.]*?rest))?/;
const REPLENISHES = /replenisheswhenyoufinish(?<rest>[^.]*?rest)/;
/** Another way to have the uses back, which stays with the player. */
const RESTORED = /restoreyouruse|unlessyou(expend|spend)/;

/** Several things, each with a use of its own. */
const EACH = /eachofthem/;

/** Marks a scan leaves inside a word, and the hyphen of a broken line. */
const SPECKS = /_|(?<=\p{L})[-­](?=\p{L})/gu;

export function plainText({ description }: Pick<PackFeature, 'description'>): string {
  return squeeze(description).replace(/’/g, "'").replace(SPECKS, '');
}

export function readUses(
  feature: PackFeature, owner: { key: string; name: string }, columns: TableColumn[],
): FeatureUses {
  const text = plainText(feature);
  const limits = text.split('.').filter((sentence) => LIMIT.test(sentence));
  if (limits.length === 0) {
    return { open: [] };
  }
  const recovery = readRecovery(text);
  const max = readMax(text, feature, owner, columns);
  if (recovery.length === 0 || !max || onceCount(limits) > 1 || EACH.test(text)) {
    return { open: limits };
  }
  const { column, name = feature.name, ...counted } = max;
  return {
    resource: { key: feature.key, name, ...counted, recovery },
    open: limits.filter((sentence) => !isRead(sentence)),
    ...(column !== undefined && { column }),
  };
}

function isRead(sentence: string): boolean {
  if (RESTORED.test(sentence)) {
    return false;
  }
  return restOfAll(sentence) !== undefined
    || [ONCE, REGAIN_ONE, REPLENISHES, /numberoftimes/].some((says) => says.test(sentence));
}

function onceCount(limits: string[]): number {
  return limits.filter((sentence) => ONCE.test(sentence)).length;
}

function readRecovery(text: string): PackResourceRecovery[] {
  const once = ONCE.exec(text)?.groups;
  const rest = once?.['rest'] ?? once?.['before'] ?? once?.['back']
    ?? REPLENISHES.exec(text)?.groups?.['rest'] ?? restOfAll(text);
  if (rest === undefined) {
    return [];
  }
  const dice = /^(\d+d\d+)longrests$/.exec(rest)?.[1];
  if (dice) {
    return [{ event: 'long_rest', restDice: dice }];
  }
  if (/^ashortorlongrest$/.test(rest)) {
    return [{ event: 'short_rest' }, { event: 'long_rest' }];
  }
  if (rest !== 'alongrest') {
    return [];
  }
  if (REGAIN_ONE.test(text)) {
    return [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }];
  }
  return [{ event: 'long_rest' }];
}

/** "… until you finish a Short or Long Rest, at the end of which you regain
 *  all your expended points" names the rest first. */
function restOfAll(text: string): string | undefined {
  return REGAIN_ALL.exec(text)?.groups?.['rest']
    ?? /finish(a[^.]*?rest),attheendofwhichyouregainall/.exec(text)?.[1];
}

type Max = Pick<PackResource, 'max' | 'maxByLevel' | 'minimum'> & { name?: string; column?: string };

function readMax(
  text: string, feature: PackFeature, owner: { key: string; name: string }, columns: TableColumn[],
): Max | undefined {
  const modifier = /numberoftimesequaltoyour(\w+?)modifier(\(minimumofonce\))?/.exec(text);
  if (modifier) {
    const ability = ABILITIES[modifier[1]!];
    return ability && { max: [{ kind: 'ability_modifier', ability }], ...(modifier[2] && { minimum: 1 }) };
  }
  if (/numberoftimesequaltoyourproficiencybonus/.test(text)) {
    return { max: [{ kind: 'proficiency_bonus' }] };
  }
  const pool = new RegExp(`equalto(${TIMES})your${squeeze(owner.name)}level`).exec(text);
  if (pool && REPLENISHES.test(text)) {
    return { max: [{ kind: 'class_level', class: owner.key, multiplier: NUMBERS[pool[1]!]! }] };
  }
  if (/inthe\w+columnofthe/.test(text)) {
    return columnMax(text, feature, owner, columns);
  }
  return writtenMax(text, feature);
}

/** "… as shown in the Channel Divinity column", where it counts uses. */
function columnMax(
  text: string, feature: PackFeature, owner: { key: string }, columns: TableColumn[],
): Max | undefined {
  const named = text.split('.').filter((sentence) => /uses|times|points/.test(sentence))
    .map((sentence) => /inthe([\w']+?)columnofthe/.exec(sentence)?.[1]).find((name) => name !== undefined);
  const column = columns.find((one) => squeeze(one.name) === named);
  if (!column) {
    return undefined;
  }
  const rows = column.values.map((value, index) => ({ level: index + 1, max: Number(value.trim()) }))
    .filter(({ level }) => level >= feature.level!);
  if (rows.length === 0 || rows.some(({ max }) => !(max > 0)) || rows.some(({ max }, i) => i > 0 && max < rows[i - 1]!.max)) {
    return undefined;
  }
  const points = /points$/.test(squeeze(column.name));
  const found = { column: column.name, ...(points && { name: column.name }) };
  if (rows.every(({ level, max }) => level === max)) {
    return { ...found, max: [{ kind: 'class_level', class: owner.key }] };
  }
  return { ...found, max: [], maxByLevel: rows.filter(({ max }, i) => i === 0 || max > rows[i - 1]!.max) };
}

/** "twice", or once, and the levels a longer text raises it at. */
function writtenMax(text: string, feature: PackFeature): Max | undefined {
  const rises = [
    ...[...text.matchAll(new RegExp(`startingatlevel(\\d+),youcanuseit(${TIMES})`, 'g'))]
      .map((found) => ({ level: Number(found[1]), max: NUMBERS[found[2]!]! })),
    ...[...text.matchAll(new RegExp(`(${TIMES})beforea(?:short|long)reststartingatlevel(\\d+)`, 'g'))]
      .map((found) => ({ level: Number(found[2]), max: NUMBERS[found[1]!]! })),
  ];
  const stated = new RegExp(`youcan(?:use|cast)[^.,]{0,40}?(${TIMES})(?!before|onaturn)`).exec(text)?.[1];
  const first = firstUses(text, stated);
  if (first === undefined) {
    return undefined;
  }
  rises.push(...additionalUses(text, first));
  if (rises.length === 0 && MORE_USES.test(text)) {
    return undefined;
  }
  if (rises.length === 0) {
    return { max: [{ kind: 'constant', amount: first }] };
  }
  return { max: [], maxByLevel: [{ level: feature.level!, max: first }, ...rises] };
}

const MORE_USES = /additionaluse|moreuses/;

/** "You gain an additional use when you reach level 6 and again at level 18." */
function additionalUses(text: string, first: number): { level: number; max: number }[] {
  const sentence = text.split('.').find((one) => /anadditionaluse/.test(one)) ?? '';
  return [...sentence.matchAll(/(?:level|levels|and|,)(\d+)/g)].map((found, i) => ({ level: Number(found[1]), max: first + i + 1 }));
}

function firstUses(text: string, stated: string | undefined): number | undefined {
  if (ONCE.test(text)) {
    return 1;
  }
  if (stated !== undefined) {
    return NUMBERS[stated];
  }
  return undefined;
}
