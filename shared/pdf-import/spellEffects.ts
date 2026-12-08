import type { AbilityCode, PackEffect, PackEffectSpeed, PackRollModifier, SpeedKind } from '../models/ContentPack';

export const ABILITIES: Record<string, AbilityCode> = {
  strength: 'STR', dexterity: 'DEX', constitution: 'CON',
  intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA',
};

/** An effect before the spell it belongs to has its final key. */
export type SpellChange = Omit<PackEffect, 'key' | 'name'>;

const ABILITY = `(?:${Object.keys(ABILITIES).join('|')})`;
const ABILITY_LIST = String.raw`${ABILITY}(?:(?:,\s*(?:and\s+)?|\s+and\s+)${ABILITY})*`;
const GRANT = String.raw`\b(Advantage|Disadvantage) on (${ABILITY_LIST})`;
/** A phrase that goes on to qualify the roll is not read. */
const END = String.raw`(?=[.,;]| and )`;
const SAVES = new RegExp(`${GRANT} saving throws( and Death Saving Throws)?${END}`, 'gi');
const CHECKS = new RegExp(`${GRANT} checks${END}`, 'gi');
const AC_BONUS = /\+(\d+) bonus to (?:AC|Armor Class)( and saving throws)?/gi;
const AC_MINIMUM = /an Armor Class of (\d+) if its AC is lower than that/gi;
const SPEED_RISE = /\bSpeed increases by (\d+) feet/gi;
const SPEED_DOUBLE = /\bSpeed is doubled/gi;
const SPEED_GRANT = /\ba (Fly|Climb|Swim) Speed (?:of (\d+) feet|equal to (?:your|its) Speed)/gi;
/** Words that say a spell changes the sheet, however it is phrased. */
const NAMED = /\b(?:Advantage|Disadvantage|Armor Class|AC|Speed)\b/;
/** A grant that is one of several options cannot be applied on its own. */
const OPTIONS = /one of the following/i;

/** The text without its advantage phrases, which name saves nobody is forced to make. */
export function withoutGrantedRolls(text: string): string {
  return text.replace(SAVES, '').replace(CHECKS, '').replace(AC_BONUS, '');
}

/** Only for text with no forced save or attack: there, a change belongs to the target. */
export function readSpellEffect(text: string): { change: SpellChange | null; unread: boolean } {
  if (OPTIONS.test(text)) {
    return { change: null, unread: NAMED.test(text) };
  }
  const change: SpellChange = { baseValue: 0 };
  readArmourClass(text, change);
  readSpeeds(text, change);
  readRolls(text, change);
  const rest = [SAVES, CHECKS, AC_BONUS, AC_MINIMUM, SPEED_RISE, SPEED_DOUBLE, SPEED_GRANT]
    .reduce((left, phrase) => left.replace(phrase, ''), text);
  const found = Object.keys(change).length > 1;
  return { change: found ? change : null, unread: NAMED.test(rest) };
}

function readArmourClass(text: string, change: SpellChange): void {
  for (const [, amount] of text.matchAll(AC_BONUS)) {
    change.armourClass = { kind: 'bonus', base: Number(amount) };
  }
  for (const [, minimum] of text.matchAll(AC_MINIMUM)) {
    change.armourClass = { kind: 'minimum', base: Number(minimum) };
  }
}

function readSpeeds(text: string, change: SpellChange): void {
  const speeds: PackEffectSpeed[] = [];
  for (const [, feet] of text.matchAll(SPEED_RISE)) {
    speeds.push({ kind: 'walk', speedDelta: Number(feet) });
  }
  if (text.match(SPEED_DOUBLE)) {
    speeds.push({ kind: 'walk', speedDelta: 0, multiplier: 2 });
  }
  for (const [, mode, feet] of text.matchAll(SPEED_GRANT)) {
    speeds.push(grantedSpeed(mode!.toLowerCase() as SpeedKind, feet));
  }
  if (speeds.length > 0) {
    change.speeds = speeds;
  }
}

function grantedSpeed(kind: SpeedKind, feet: string | undefined): PackEffectSpeed {
  if (feet === undefined) {
    return { kind, speedDelta: 0 };
  }
  return { kind, speedDelta: 0, fixed: Number(feet) };
}

function readRolls(text: string, change: SpellChange): void {
  const rolls: PackRollModifier[] = [];
  for (const [, direction, list, death] of text.matchAll(SAVES)) {
    const kind = direction!.toLowerCase() as 'advantage' | 'disadvantage';
    rolls.push(...abilitiesIn(list!).map((ability) => ({ scope: 'save', ability, kind })));
    if (death) {
      rolls.push({ scope: 'death_save', kind });
    }
  }
  for (const [, direction, list] of text.matchAll(CHECKS)) {
    const kind = direction!.toLowerCase() as 'advantage' | 'disadvantage';
    rolls.push(...abilitiesIn(list!).map((ability) => ({ scope: 'ability_check', ability, kind })));
  }
  for (const [, amount, saves] of text.matchAll(AC_BONUS)) {
    if (saves) {
      rolls.push({ scope: 'save', kind: 'flat', amount: Number(amount) });
    }
  }
  if (rolls.length > 0) {
    change.rollModifiers = rolls;
  }
}

function abilitiesIn(list: string): AbilityCode[] {
  return list.toLowerCase().match(new RegExp(ABILITY, 'g'))!.map((name) => ABILITIES[name]!);
}
