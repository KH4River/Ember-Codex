import type { PackClass, PackFeature } from '../models/ContentPack';
import { squeeze } from './prose';

/** What a class's rules say in prose and the app applies. */

const ATTACKS: [RegExp, number][] = [
  [/attacktwiceinsteadofonce/, 2], [/attackthreetimesinsteadofonce/, 3], [/attackfourtimesinsteadofonce/, 4],
];
const ANY_ON_REST = /finishalongrest,youcanchangeyourlistofpreparedspells/;
const ONE_ON_REST = /finishalongrest,youcanreplaceonespell/;
/** Features whose picks the class's own fields hold. */
const HELD = /^(abilityscoreimprovement|epicboon|spellcasting|pactmagic|weaponmastery|fightingstyle|.*subclass)$/;

type TextMechanics = Pick<PackClass, 'attackCounts' | 'preparedChange'>;

export function textMechanics(
  features: PackFeature[], progression: PackClass['castingProgression'] | undefined,
): TextMechanics {
  const values: TextMechanics = {};
  const attackCounts = features.flatMap(({ level, description }) =>
    ATTACKS.filter(([says]) => says.test(squeeze(description))).map(([, attacks]) => ({ level: level!, attacks })));
  if (attackCounts.length > 0) {
    values.attackCounts = attackCounts;
  }
  if (progression && progression !== 'none') {
    values.preparedChange = preparedChange(features);
  }
  return values;
}

function preparedChange(features: PackFeature[]): NonNullable<PackClass['preparedChange']> {
  const says = (text: RegExp) => features.some(({ description }) => text.test(squeeze(description)));
  if (says(ANY_ON_REST)) {
    return 'long_rest_any';
  }
  if (says(ONE_ON_REST)) {
    return 'long_rest_one';
  }
  return 'level_up';
}

/** A feature with several tables of spells lets the player pick one. */
const SPELL_TABLE = /^Level 3: /gm;

export function isHeld(name: string): boolean {
  return HELD.test(squeeze(name));
}

export function picksTable({ description }: PackFeature): boolean {
  return (description.match(SPELL_TABLE) ?? []).length > 1;
}
