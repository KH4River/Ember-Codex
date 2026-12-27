import type { PackAbilityDamage, PackSpell } from '../models/ContentPack';
import { ABILITIES, readSpellEffect, withoutGrantedRolls, type SpellChange } from './spellEffects';
import type { DraftNote } from './types';

type Mechanics = Pick<PackSpell, 'save' | 'attack' | 'damage' | 'damageTypes' | 'scaling'>;

const TYPE = '(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)';
const SAVE = new RegExp(`(${Object.keys(ABILITIES).join('|')}) saving throw`, 'gi');
const ATTACK = /makes? a (ranged|melee) spell attack/i;
/** Dice that deal damage, with whatever stands between them and the word. */
const DAMAGE = new RegExp(
  `(?<dice>\\d+d\\d+)(?<bonus>\\s*\\+\\s*\\d+)?\\s+(?<types>(?:${TYPE}(?:,\\s*|,?\\s+or\\s+))*${TYPE}\\s+)?damage`,
  'gi',
);
const SCALING = /^(Using a Higher-Level Spell Slot|Cantrip Upgrade|At Higher Levels)\./;
const HEALING = /\b(?:regain|restor)\w*\b[^.]*\bHit Points?\b|\bTemporary Hit Points\b/i;
const SLOT_SCALING =
  /^Using a Higher-Level Spell Slot\. The damage increases by (?<added>\d+)d(?<die>\d+) for each spell slot level above (?<above>\d)\.$/;
const CANTRIP_SCALING =
  /^Cantrip Upgrade\. The damage increases by \d+d\d+ when you reach levels 5 \((?<at5>\d+d\d+)\), 11 \((?<at11>\d+d\d+)\), and 17 \((?<at17>\d+d\d+)\)\.$/;
/** Words that say a spell has a mechanic, however it is phrased. */
const NAMED = {
  save: /saving throw/i,
  attack: /spell attack/i,
  damage: new RegExp(`${TYPE} damage`, 'i'),
};

/** Takes only what a stock phrase states exactly. Anything else stays in the
 *  description and is noted. */
export function readSpellMechanics(description: string, spellLevel: number):
  { values: Mechanics; effect: SpellChange | null; notes: DraftNote[] } {
  const values: Mechanics = {};
  const notes: DraftNote[] = [];
  const paragraphs = description.split('\n\n');
  const scalingStart = paragraphs.findIndex((paragraph) => SCALING.test(paragraph));
  let base = description;
  if (scalingStart >= 0) {
    base = paragraphs.slice(0, scalingStart).join('\n\n');
  }
  const forced = withoutGrantedRolls(base);
  readSave(forced, values, notes);
  readAttack(base, values);
  readDamage(base, values, notes);
  noteSilentMisses(forced, values, notes);
  const effect = readOwnEffect(base, forced, notes);
  readScaling(paragraphs[scalingStart], spellLevel, values, notes);
  if (HEALING.test(description)) {
    notes.push({ kind: 'unmapped-mechanic', field: 'heal' });
  }
  return { values, effect, notes };
}

function readOwnEffect(text: string, forced: string, notes: DraftNote[]): SpellChange | null {
  if (NAMED.save.test(forced) || NAMED.attack.test(forced)) {
    return null;
  }
  const { change, unread } = readSpellEffect(text);
  if (unread) {
    notes.push({ kind: 'unmapped-mechanic', field: 'effects' });
  }
  return change;
}

function readSave(text: string, values: Mechanics, notes: DraftNote[]): void {
  const abilities = [...new Set([...text.matchAll(SAVE)].map((match) => match[1]!.toLowerCase()))];
  const [first, second] = abilities;
  if (second) {
    notes.push({ kind: 'unmapped-mechanic', field: 'save' });
  } else if (first) {
    values.save = { ability: ABILITIES[first]! };
  }
}

function noteSilentMisses(text: string, values: Mechanics, notes: DraftNote[]): void {
  for (const field of Object.keys(NAMED) as (keyof typeof NAMED)[]) {
    if (NAMED[field].test(text) && !values[field] && !notes.some((note) => note.field === field)) {
      notes.push({ kind: 'unmapped-mechanic', field });
    }
  }
}

/** Only growth in damage has to be read: any other upgrade stays prose. */
function readScaling(
  paragraph: string | undefined, spellLevel: number, values: Mechanics, notes: DraftNote[],
): void {
  if (!paragraph || !/damage/i.test(paragraph)) {
    return;
  }
  const damage = values.damage?.[0];
  let scaling: PackSpell['scaling'] | null = null;
  if (damage) {
    scaling = slotScaling(paragraph, spellLevel, damage) ?? cantripScaling(paragraph, damage);
  }
  if (scaling) {
    values.scaling = scaling;
  } else {
    notes.push({ kind: 'unmapped-mechanic', field: 'scaling' });
  }
}

function slotScaling(
  paragraph: string, spellLevel: number, { dice, type }: PackAbilityDamage,
): PackSpell['scaling'] | null {
  const stated = SLOT_SCALING.exec(paragraph)?.groups;
  const [count, die] = dice.split('d');
  if (!stated || stated['die'] !== die || Number(stated['above']) !== spellLevel) {
    return null;
  }
  return Array.from({ length: 9 - spellLevel }, (_, index) => {
    const grown = Number(count) + Number(stated['added']) * (index + 1);
    return { level: spellLevel + index + 1, damage: [{ dice: `${grown}d${die}`, type }] };
  });
}

function cantripScaling(paragraph: string, { type }: PackAbilityDamage): PackSpell['scaling'] | null {
  const stated = CANTRIP_SCALING.exec(paragraph)?.groups;
  if (!stated) {
    return null;
  }
  return [5, 11, 17].map((level) => ({ level, damage: [{ dice: stated[`at${level}`]!, type }] }));
}

function readAttack(text: string, values: Mechanics): void {
  if (ATTACK.test(text)) {
    values.attack = { bonus: 0 };
  }
}

/** One die and one type, said once or repeatedly, is the only sure case. */
function readDamage(text: string, values: Mechanics, notes: DraftNote[]): void {
  const found = [...text.matchAll(DAMAGE)].map((match) => match.groups!);
  if (found.length === 0) {
    return;
  }
  const pairs = new Set(found.map((damage) => `${damage['dice']} ${damage['types']?.trim().toLowerCase()}`));
  const unsure = found.some((damage) => damage['bonus'] || !damage['types'] || /,| or /i.test(damage['types'].trim()));
  if (unsure || pairs.size > 1) {
    notes.push({ kind: 'unmapped-mechanic', field: 'damage' });
    return;
  }
  const [dice = '', type = ''] = [...pairs][0]!.split(' ');
  values.damage = [{ dice, type }];
  values.damageTypes = [{ damageType: type, selection: 'fixed', delivery: 'cast' }];
}
