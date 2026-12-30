import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { sheetWith, spell } from '../testing/sheet-fixture';
import { experienceText } from './sheetProfile';
import { sectionTiles } from './sheetTiles';
import { coinText } from './sheetText';

const t = (message: MessageRef): string => translate(EN, message);
const tile = (sheet: SheetData, section: string) =>
  sectionTiles(sheet, t).find((entry) => entry.section === section);
const withXp = (experiencePoints: number | null): SheetData => {
  const sheet = sheetWith();
  return { ...sheet, character: { ...sheet.character, experiencePoints } };
};

describe('the section tiles', () => {
  it('are one for each section the sheet has', () => {
    expect(sectionTiles(sheetWith(), t).map((entry) => entry.section)).toEqual([
      'actions',
      'abilities',
      'features',
      'inventory',
      'character',
    ]);
  });

  it('leave a tile with nothing to say empty', () => {
    expect(tile(sheetWith(), 'features')).toEqual({ section: 'features', lines: [], pools: [] });
  });

  it('show the slots left of each level and pact', () => {
    const sheet = sheetWith({
      spells: [spell()],
      spellSlotMax: [
        { pool: 'spellcasting', level: 1, max: 4 },
        { pool: 'pact', level: 2, max: 2 },
      ],
      spellSlots: [
        {
          pool: 'spellcasting',
          slotLevel: 1,
          spent: 2,
          shortRestGeneration: 0,
          longRestGeneration: 0,
        },
      ],
    });

    const pools = tile(sheet, 'spells')?.pools ?? [];

    expect(pools.map((pool) => pool.label)).toEqual(['Level 1', 'Pact slots']);
    expect(pools[0].pips.map((pip) => pip.used)).toEqual([true, true, false, false]);
  });

  it('show experience unless the character levels by milestone', () => {
    expect(tile(withXp(6500), 'character')?.lines).toEqual([experienceText(withXp(6500), t)]);
    expect(tile(withXp(null), 'character')?.lines).toEqual([]);
  });

  it('show the coins and how many items there are', () => {
    expect(tile(sheetWith(), 'inventory')?.lines).toEqual([coinText(0, t), 'Items: 0']);
  });
});
