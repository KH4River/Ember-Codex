import type { AbilityCode, PackSpell } from '../models/ContentPack';
import type { DraftNote } from './types';

type Mechanics = Pick<PackSpell, 'save' | 'attack' | 'damage' | 'damageTypes'>;

const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON',
  intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};
const TYPE = '(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)';
const SAVE = new RegExp(`(${Object.keys(ABILITIES).join('|')}) saving throw`, 'gi');
const ATTACK = /makes? a (ranged|melee) spell attack/i;
/** Dice that deal damage, with whatever stands between them and the word. */
const DAMAGE = new RegExp(
  `(?<dice>\\d+d\\d+)(?<bonus>\\s*\\+\\s*\\d+)?\\s+(?<types>(?:${TYPE}(?:,\\s*|,?\\s+or\\s+))*${TYPE}\\s+)?damage`,
  'gi',
);
const SCALING = /^(Using a Higher-Level Spell Slot|Cantrip Upgrade|At Higher Levels)\./;
const HEALING = /\bregains?\b[^.]*\bHit Points?\b/i;
/** Words that say a spell has a mechanic, however it is phrased. */
const NAMED = {
  save: /saving throw/i,
  attack: /spell attack/i,
  damage: new RegExp(`${TYPE} damage`, 'i'),
};

/** Takes only what a stock phrase states exactly. Anything else stays in the
 *  description and is noted. */
export function readSpellMechanics(description: string): { values: Mechanics; notes: DraftNote[] } {
  const values: Mechanics = {};
  const notes: DraftNote[] = [];
  const paragraphs = description.split('\n\n');
  const scalingStart = paragraphs.findIndex((paragraph) => SCALING.test(paragraph));
  let base = description;
  if (scalingStart >= 0) {
    base = paragraphs.slice(0, scalingStart).join('\n\n');
  }
  readSave(base, values, notes);
  readAttack(base, values);
  readDamage(base, values, notes);
  noteSilentMisses(base, values, notes);
  if (scalingStart >= 0) {
    notes.push({ kind: 'unmapped-mechanic', field: 'scaling' });
  }
  if (HEALING.test(description)) {
    notes.push({ kind: 'unmapped-mechanic', field: 'heal' });
  }
  return { values, notes };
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
