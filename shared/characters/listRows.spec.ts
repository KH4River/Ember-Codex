import { describe, expect, it } from 'vitest';

import type { CharacterSummary } from '../models/Character';
import { characterFileName, classText, matching, matchesName, previewStats, previewStatsOf } from './listRows';
import { sheetWith } from '../testing/sheet-fixture';

const character = (
  name: string,
  classes: [string, number][],
  species = 'Elf'
): CharacterSummary => ({
  uuid: name,
  name,
  imageSrc: null,
  imageAltText: null,
  species,
  background: 'Wayfarer',
  level: classes.reduce((sum, [, level]) => sum + level, 0),
  classes: classes.map(([className, level]) => ({ name: className, level })),
});

describe('the characters list', () => {
  const thia = character('Thía', [['Rogue', 5]]);
  const bram = character(
    'Bram',
    [
      ['Fighter', 3],
      ['Cleric', 2],
    ],
    'Humano'
  );

  it('names one class alone, since the row already says the level', () => {
    expect(classText(thia)).toBe('Rogue');
  });

  it('gives each class its level when there is more than one', () => {
    expect(classText(bram)).toBe('Fighter 3 / Cleric 2');
  });

  it('searches name, class and species, ignoring case and accents', () => {
    expect(matching([thia, bram], 'thia')).toEqual([thia]);
    expect(matching([thia, bram], 'CLERIC')).toEqual([bram]);
    expect(matching([thia, bram], 'húmano')).toEqual([bram]);
  });

  it('keeps everyone for a blank search', () => {
    expect(matching([thia, bram], '  ')).toEqual([thia, bram]);
  });

  it('keeps a file name readable and never without letters', () => {
    expect(characterFileName('Thía Vell')).toBe('Thia_Vell.json');
    expect(characterFileName('Brom.2')).toBe('Brom.2.json');
    expect(characterFileName('日本')).toBe('character.json');
    expect(characterFileName('')).toBe('character.json');
  });
});

describe('previewStats', () => {
  it('reads armour class and hit points off the sheet', () => {
    const sheet = sheetWith();
    expect(previewStats(sheet)).toEqual({
      armourClass: 10,
      hp: sheet.character.hp.current,
      maxHp: sheet.character.hp.max,
    });
  });
});

describe('the preview numbers of a list', () => {
  it('reads each listed character and leaves out one that is gone', async () => {
    const api = {
      loadSheet: async (uuid: string) => {
        if (uuid === 'Gone') return null;
        return sheetWith({});
      },
    };

    const stats = await previewStatsOf(api, [
      character('Thia', [['Rogue', 5]]),
      character('Gone', [['Rogue', 1]]),
    ]);

    expect([...stats]).toEqual([['Thia', previewStats(sheetWith({}))]]);
  });
});

describe('matchesName', () => {
  it('finds the query anywhere in the name, ignoring case and accents', () => {
    expect(matchesName('Dragonborn', 'GO')).toBe(true);
    expect(matchesName('Bárbaro', 'barb')).toBe(true);
    expect(matchesName('Barbaro', 'bár')).toBe(true);
    expect(matchesName('Goliath', ' lia ')).toBe(true);
    expect(matchesName('Elf', 'go')).toBe(false);
  });

  it('keeps every name while nothing is typed', () => {
    expect(matchesName('Elf', '')).toBe(true);
  });
});
