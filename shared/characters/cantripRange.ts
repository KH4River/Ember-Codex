import type { SheetEffect, SheetSpellContent } from '../models/Sheet';

/** A range the content prints as one distance: "120 feet", or "36 m". */
const DISTANCE = /^(\d+(?:,\d+)?) (feet|m)$/;
const METRES_PER_FOOT = 0.3;

/** The spells with the longer range a feature gives the cantrips of a class. */
export function withCantripRange(
  spells: readonly SheetSpellContent[],
  effects: readonly SheetEffect[],
): SheetSpellContent[] {
  return spells.map((spell) => {
    if (spell.level > 0) return spell;
    let range = spell.range;
    for (const { cantripRange } of effects) {
      if (cantripRange === undefined || cantripRange.class !== spell.classRef) continue;
      range = longerRange(range, cantripRange.minRange, cantripRange.bonusRange);
    }
    return { ...spell, range };
  });
}

/** The range with `bonus` feet added, in the unit it was printed in. A range
 *  shorter than `least` feet, or one that is not a distance, stays. */
function longerRange(range: string, least: number, bonus: number): string {
  const match = DISTANCE.exec(range);
  if (match === null) return range;
  const value = Number(match[1].replace(',', '.'));
  if (match[2] === 'feet') {
    if (value < least) return range;
    return `${value + bonus} feet`;
  }
  if (value < least * METRES_PER_FOOT) return range;
  const longer = Math.round((value + bonus * METRES_PER_FOOT) * 10) / 10;
  return `${String(longer).replace('.', ',')} m`;
}
