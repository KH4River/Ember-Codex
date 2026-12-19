import { describe, expect, it } from 'vitest';

import type { SheetData } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import { vitals } from './sheetVitals';

const at = (current: number, overrides: Partial<SheetData> = {}): SheetData => {
  const base = sheetWith(overrides);
  return { ...base, character: { ...base.character, hp: { max: 10, current, temp: 3 } } };
};

describe('vitals', () => {
  it('gives the numbers the pinned block shows', () => {
    expect(vitals(at(8, { speed: 30 }))).toEqual({
      hp: 8,
      max: 10,
      temp: 3,
      bloodied: false,
      armourClass: 10,
      initiative: 0,
      speed: 30,
      proficiencyBonus: 2,
      armourClassManual: false,
      speedManual: false,
    });
  });

  it('reports the proficiency bonus of the character level', () => {
    const base = sheetWith();
    const atLevel = (level: number) =>
      sheetWith({
        character: { ...base.character, classes: [{ class: 'test/fighter', level, subclass: null }] },
      });

    expect(vitals(atLevel(1)).proficiencyBonus).toBe(2);
    expect(vitals(atLevel(5)).proficiencyBonus).toBe(3);
  });

  it('is bloodied at half and not at 0', () => {
    expect(vitals(at(5)).bloodied).toBe(true);
    expect(vitals(at(0)).bloodied).toBe(false);
  });

  it('says which numbers the player set by hand', () => {
    const base = sheetWith();
    const rules = { ...base.character.rules, armourClassOverride: 18, speedOverride: 40 };
    const sheet = sheetWith({ character: { ...base.character, rules } });

    expect(vitals(sheet)).toMatchObject({ armourClassManual: true, speedManual: true });
  });

  it('has no speed when nothing gives one', () => {
    expect(vitals(at(8)).speed).toBeNull();
  });
});
