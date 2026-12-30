import { readFileSync } from 'node:fs';

import type { SheetResource } from '../models/Sheet';
import { action, deepFreeze, sheetWith, spell } from '../testing/sheet-fixture';
import { toCombatSave } from './sheetSave';

const pool: SheetResource = {
  ref: 'test/pool',
  name: 'Pool',
  classRef: null,
  featureRef: null,
  terms: [],
  maxByLevel: [],
  minimum: 0,
  recovery: [],
  level: 3,
  spent: 2,
  maxOverride: 5,
  shortRestGeneration: 1,
  longRestGeneration: 4,
};

describe('toCombatSave', () => {
  const base = sheetWith();
  const sheet = deepFreeze(
    sheetWith({
      character: {
        ...base.character,
        inspiration: true,
        rules: {
          ...base.character.rules,
          armourClassOverride: 17,
          speedOverride: 40,
          shortcuts: ['inventory', 'features'],
        },
      },
      resources: [pool],
      actions: [action()],
      spells: [spell()],
    }),
  );

  it('keeps each stored field and nothing derived from content', () => {
    expect(Object.keys(toCombatSave(sheet)).sort()).toEqual([
      'actionUses',
      'activeEffects',
      'armourClassOverride',
      'coins',
      'combat',
      'concentration',
      'conditions',
      'experiencePoints',
      'goldCp',
      'hp',
      'inspiration',
      'items',
      'resources',
      'rests',
      'rollLog',
      'rollPreferences',
      'shortcuts',
      'speedOverride',
      'spellSlots',
      'uses',
    ]);
  });

  it('keeps the shortcuts', () => {
    expect(toCombatSave(sheet).shortcuts).toEqual(['inventory', 'features']);
  });

  it('stores a pool as its counters only', () => {
    expect(toCombatSave(sheet).resources).toEqual([
      {
        resource: 'test/pool',
        spent: 2,
        maxOverride: 5,
        shortRestGeneration: 1,
        longRestGeneration: 4,
      },
    ]);
  });

  it('reads the character’s own numbers and overrides', () => {
    const save = toCombatSave(sheet);
    expect(save.inspiration).toBe(true);
    expect(save.hp).toBe(sheet.character.hp);
    expect(save.armourClassOverride).toBe(17);
    expect(save.speedOverride).toBe(40);
  });

  it('reads no ambient randomness or clock', () => {
    const source = readFileSync(new URL('./sheetSave.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});
