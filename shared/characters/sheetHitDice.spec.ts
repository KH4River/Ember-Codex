import { EN } from '../i18n/en';
import { translate } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { deepFreeze, sheetWith } from '../testing/sheet-fixture';
import {
  affordableSpend,
  hitDiceLeft,
  hitDicePool,
  spendTotal,
  withSpent,
} from './sheetHitDice';
import { healFromHitDice, longRest, rollHitDicePool } from './sheetRest';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const now = () => NOW;
const english = (message: Parameters<typeof translate>[1]) => translate(EN, message);

const classEntry = (ref: string, level: number, hitDie: number) => ({
  ref,
  name: ref,
  level,
  hitDie,
  spellcastingAbility: null,
  castingProgression: 'none' as const,
});

/** A fighter 5 (d10), a wizard 3 (d6) and a ranger 2 (d10). */
const multiclass = (spent: SheetData['character']['hp']['hitDiceSpent'] = {}): SheetData => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      character: { ...base.character, hp: { max: 60, current: 10, temp: 0, hitDiceSpent: spent } },
      classes: [classEntry('a/fighter', 5, 10), classEntry('a/wizard', 3, 6), classEntry('a/ranger', 2, 10)],
    }),
  );
};

describe('hit dice pool', () => {
  it('adds the levels of the classes that share a die and leaves out unused sizes', () => {
    expect(hitDicePool(multiclass())).toEqual([
      { sides: 6, total: 3, spent: 0, left: 3 },
      { sides: 10, total: 7, spent: 0, left: 7 },
    ]);
  });

  it('keeps a spent count per size and never goes below none left', () => {
    const rows = hitDicePool(multiclass({ 6: 1, 10: 99 }));
    expect(rows.map((row) => row.left)).toEqual([2, 0]);
    expect(hitDiceLeft(multiclass({ 6: 1, 10: 2 }))).toBe(7);
  });

  it('cuts a request to what each size has left', () => {
    const sheet = multiclass({ 6: 2 });
    expect(affordableSpend(sheet, { 6: 5, 10: 2.9, 8: 3, 12: -1 })).toEqual({ 6: 1, 10: 2 });
    expect(spendTotal({ 6: 1, 10: 2 })).toBe(3);
  });

  it('adds a spend to the spent counts', () => {
    expect(withSpent({ 6: 1 }, { 6: 1, 10: 2 })).toEqual({ 6: 2, 10: 2 });
    expect(withSpent(undefined, {})).toEqual({});
  });

  it('rolls each chosen size with its own die', () => {
    const rolled = rollHitDicePool({ 6: 1, 10: 2 }, 2, () => 0);
    expect(rolled.dice.map((die) => die.sides)).toEqual([6, 10, 10]);
    expect(rolled.healed).toBe(3 * (1 + 2));
  });

  it('marks the spent dice on the size they were rolled from', () => {
    const next = healFromHitDice(multiclass({ 10: 1 }), { 6: 1, 10: 2 }, 9, english, now);
    expect(next.character.hp.hitDiceSpent).toEqual({ 6: 1, 10: 3 });
    expect(next.character.hp.current).toBe(19);
  });

  it('is restored in every size by a long rest', () => {
    const next = longRest(multiclass({ 6: 3, 10: 4 }), english, now, () => 0);
    expect(hitDiceLeft(next)).toBe(10);
  });
});
