import { describe, expect, it } from 'vitest';

import type { SheetSection } from '../models/SheetSection';
import type { SheetData, SheetSpellContent } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import {
  openSection,
  pageOffset,
  pickShortcut,
  sectionPage,
  setShortcuts,
  sheetSections,
  shortcutsFor,
  turnPage,
  type PageIndex,
} from './sheetSections';

const plain = sheetWith();
const caster = sheetWith({ spells: [{ ref: 'test/spell' } as SheetSpellContent] });
const chose = (sheet: SheetData, first: SheetSection, second: SheetSection) =>
  setShortcuts(sheet, [first, second]);

describe('the sheet sections', () => {
  it('lists Spells only for a character who can cast', () => {
    expect(sheetSections(plain)).toEqual([
      'actions',
      'abilities',
      'features',
      'inventory',
      'character',
    ]);
    expect(sheetSections(caster)[1]).toBe('spells');
  });
});

describe('the shortcuts', () => {
  it('default by what the character can do', () => {
    expect(shortcutsFor(caster)).toEqual(['actions', 'spells']);
    expect(shortcutsFor(plain)).toEqual(['actions', 'abilities']);
  });

  it('are the chosen pair', () => {
    expect(shortcutsFor(chose(plain, 'inventory', 'features'))).toEqual(['inventory', 'features']);
  });

  it('replace a Spells the character cannot cast and keep the stored pair', () => {
    expect(shortcutsFor(chose(plain, 'spells', 'actions'))).toEqual(['abilities', 'actions']);
    expect(shortcutsFor(chose(plain, 'abilities', 'spells'))).toEqual(['abilities', 'features']);
    expect(chose(plain, 'spells', 'actions').character.rules.shortcuts).toEqual([
      'spells',
      'actions',
    ]);
  });

  it('are cleared by choosing none', () => {
    const cleared = setShortcuts(chose(plain, 'inventory', 'features'), null);
    expect(cleared.character.rules.shortcuts).toBeUndefined();
  });

  it('are picked two taps in bar order', () => {
    expect(pickShortcut([], 'spells')).toEqual(['spells']);
    expect(pickShortcut(['spells'], 'actions')).toEqual(['spells', 'actions']);
    expect(pickShortcut(['spells'], 'spells')).toEqual([]);
    expect(pickShortcut(['spells', 'actions'], 'features')).toEqual(['features']);
  });
});

describe('the sheet pages', () => {
  it('go round', () => {
    expect(turnPage(2, 1)).toBe(0);
    expect(turnPage(0, -1)).toBe(2);
    expect(([0, 1, 2] as PageIndex[]).map((page) => pageOffset(page, 0))).toEqual([0, 1, -1]);
  });

  it('open a shortcut on its page and any other section on the third', () => {
    expect(openSection(['actions', 'spells'], 'spells', null)).toEqual({ page: 1, third: null });
    expect(openSection(['actions', 'spells'], 'inventory', null)).toEqual({
      page: 2,
      third: 'inventory',
    });
    expect(openSection(['actions', 'spells'], 'actions', 'inventory')).toEqual({
      page: 0,
      third: 'inventory',
    });
  });
});

describe('the page a view takes', () => {
  const bar = ['actions', 'spells'] as const;

  it('keeps each shortcut on its own page and the tiles on the third', () => {
    expect(sectionPage(bar, 'spells', null)).toBe(1);
    expect(sectionPage(bar, null, null)).toBe(2);
    expect(sectionPage(bar, 'inventory', null)).toBeNull();
  });

  it('gives the third page to the section picked from the tiles', () => {
    expect(sectionPage(bar, 'inventory', 'inventory')).toBe(2);
    expect(sectionPage(bar, null, 'inventory')).toBeNull();
  });

  it('shows the tiles when the picked section has become a shortcut', () => {
    expect(sectionPage(bar, null, 'actions')).toBe(2);
  });
});
