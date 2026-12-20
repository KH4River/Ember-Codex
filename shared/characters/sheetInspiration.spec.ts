import { describe, expect, it } from 'vitest';

import type { SheetData } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import { toCombatSave } from './sheetSave';
import { toggleInspiration } from './sheetInspiration';

const inspired = (value: boolean): SheetData => {
  const base = sheetWith();
  return { ...base, character: { ...base.character, inspiration: value } };
};

describe('toggleInspiration', () => {
  it('gives inspiration to a character who has none', () => {
    expect(toggleInspiration(inspired(false)).character.inspiration).toBe(true);
  });

  it('spends inspiration the character has', () => {
    expect(toggleInspiration(inspired(true)).character.inspiration).toBe(false);
  });

  it('is part of what the sheet stores', () => {
    expect(toCombatSave(toggleInspiration(inspired(false))).inspiration).toBe(true);
  });
});
