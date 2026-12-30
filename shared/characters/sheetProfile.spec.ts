import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { SheetData } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import {
  canLevelUp,
  canLevelUpAt,
  changeExperience,
  experienceAmount,
  experienceNotice,
  experienceText,
  identityRows,
  levelAndClass,
  toolRows,
  trainingRows,
} from './sheetProfile';

const t = (message: MessageRef): string => translate(EN, message);

const character = (overrides: Partial<SheetData['character']>): SheetData => {
  const base = sheetWith();
  return sheetWith({ character: { ...base.character, ...overrides } });
};

const classed = (...classes: [string, number][]): SheetData => {
  const picked = classes.map(([name, level]) => ({
    class: `test/${name}`,
    level,
    subclass: null,
  }));
  const content = classes.map(([name, level]) => ({
    ref: `test/${name}`,
    name,
    level,
    hitDie: 8,
    spellcastingAbility: null,
    castingProgression: 'none' as const,
  }));
  return { ...character({ classes: picked }), classes: content };
};

describe('identityRows', () => {
  it('lists only the fields the player filled in', () => {
    const sheet = character({
      identity: {
        ...sheetWith().character.identity,
        alignment: 'Neutral',
        ideals: '  ',
        bonds: null,
      },
    });
    expect(identityRows(sheet, t)).toEqual([{ label: 'Alignment', value: 'Neutral' }]);
  });
});

describe('experienceText', () => {
  it('names milestone levelling when there is no count', () => {
    expect(experienceText(character({ experiencePoints: null }), t)).toBe('Milestone levelling');
    expect(experienceText(character({ experiencePoints: 300 }), t)).toBe('300 XP');
  });
});

const withXp = (sheet: SheetData, experiencePoints: number): SheetData => ({
  ...sheet,
  character: { ...sheet.character, experiencePoints },
});

describe('experienceNotice', () => {
  it('stays silent for milestone levelling', () => {
    expect(experienceNotice(character({ experiencePoints: null }), t)).toBeNull();
  });

  it('says how much XP is missing for the next level', () => {
    const notice = experienceNotice(withXp(classed(['Wizard', 1]), 100), t);
    expect(notice).toBe('200 XP to level 2.');
  });

  it('says when there is enough XP, without naming a level change', () => {
    const notice = experienceNotice(withXp(classed(['Wizard', 1]), 300), t);
    expect(notice).toBe('Enough XP for level 2. Level up when your table does.');
  });
});

describe('trainingRows', () => {
  it('leaves an empty group out', () => {
    const sheet = sheetWith({
      training: { armourTypes: ['light'], weaponCategories: [], weaponLimits: [], tools: [], languages: [] },
    });
    expect(trainingRows(sheet, t)).toEqual([
      { label: 'Armour', values: [t({ key: 'armour.light' })] },
    ]);
  });
});

describe('trainingRows with a limited category', () => {
  it('names the properties a weapon needs, as alternatives', () => {
    const sheet = sheetWith({
      training: {
        armourTypes: [],
        weaponCategories: ['simple_melee'],
        weaponLimits: [{ category: 'martial_melee', properties: ['finesse', 'light'] }],
        tools: [],
        languages: [],
      },
    });
    expect(trainingRows(sheet, t)).toEqual([
      { label: 'Weapons', values: ['Simple melee', 'Martial melee (Finesse or Light)'] },
    ]);
  });
});

describe('toolRows', () => {
  const sheet = sheetWith({
    training: {
      armourTypes: [],
      weaponCategories: [],
      weaponLimits: [],
      tools: [
        { ref: 'my-pack/kit', name: 'Kit', ability: 'INT' },
        { ref: 'my-pack/old-tool', name: 'Old Tool', ability: null },
      ],
      languages: [],
    },
  });

  it('offers a roll only for a tool that states its ability', () => {
    expect(toolRows(sheet, t)).toEqual([
      { ref: 'my-pack/kit', label: 'Kit', canRoll: true },
      { ref: 'my-pack/old-tool', label: 'Old Tool', canRoll: false },
    ]);
  });

  it('keeps the tools out of the plain training lists', () => {
    expect(trainingRows(sheet, t)).toEqual([]);
  });
});

describe('levels', () => {
  it('offers a level up from 1 to 19', () => {
    expect(canLevelUp(classed())).toBe(false);
    expect(canLevelUp(classed(['Wizard', 1]))).toBe(true);
    expect(canLevelUp(classed(['Wizard', 19]))).toBe(true);
    expect(canLevelUp(classed(['Wizard', 20]))).toBe(false);
  });

  it('prints one class after the level, more as a class line', () => {
    expect(levelAndClass(classed(['Wizard', 3]), t)).toBe('Level 3 Wizard');
    expect(levelAndClass(classed(['Wizard', 3], ['Cleric', 1]), t)).toBe('Wizard 3 / Cleric 1');
    expect(levelAndClass(classed(), t)).toBe('Level 0');
  });
});

describe('changing the experience total', () => {
  const at = (experiencePoints: number | null): SheetData =>
    ({ character: { experiencePoints } }) as unknown as SheetData;

  it('adds and removes, never below 0', () => {
    expect(changeExperience(at(250), 50).character.experiencePoints).toBe(300);
    expect(changeExperience(at(250), -50).character.experiencePoints).toBe(200);
    expect(changeExperience(at(30), -50).character.experiencePoints).toBe(0);
  });

  it('leaves milestone levelling alone', () => {
    const milestone = at(null);
    expect(changeExperience(milestone, 50)).toBe(milestone);
  });

  it('reads a whole amount above 0', () => {
    expect(['150', '0', '-5', '1.5', 'x', ''].map(experienceAmount)).toEqual([
      150, null, null, null, null, null,
    ]);
  });
});

describe('canLevelUpAt', () => {
  it('needs a level to gain', () => {
    expect([0, 1, 19, 20].map(canLevelUpAt)).toEqual([false, true, true, false]);
  });
});
