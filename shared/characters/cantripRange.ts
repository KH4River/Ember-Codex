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
    for (const { cantripRange, pickedSpells } of effects) {
      if (cantripRange === undefined || cantripRange.class !== spell.classRef) continue;
      if (cantripRange.picked === true && !pickedSpells?.includes(spell.ref)) continue;
      range = longerRange(range, cantripRange.minRange, cantripRange.bonusRange);
    }
    return { ...spell, range };
  });
}

/** Whether the range is a distance of at least this many feet. */
export function reaches(range: string, feet: number): boolean {
  const match = DISTANCE.exec(range);
  if (match === null) return false;
  const value = Number(match[1].replace(',', '.'));
  if (match[2] === 'feet') return value >= feet;
  return value >= feet * METRES_PER_FOOT;
}

/** The range with `bonus` feet added, in the unit it was printed in. A range
 *  shorter than `least` feet, or one that is not a distance, stays. */
function longerRange(range: string, least: number, bonus: number): string {
  const match = DISTANCE.exec(range);
  if (match === null || !reaches(range, least)) return range;
  const value = Number(match[1].replace(',', '.'));
  if (match[2] === 'feet') return `${value + bonus} feet`;
  const longer = Math.round((value + bonus * METRES_PER_FOOT) * 10) / 10;
  return `${String(longer).replace('.', ',')} m`;
}
