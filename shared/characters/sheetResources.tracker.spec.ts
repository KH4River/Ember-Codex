import { describe, expect, it } from 'vitest';

import type { SheetResource } from '../models/Sheet';
import { sheetWith } from '../testing/sheet-fixture';
import { trackerRows } from './sheetResources';

const resource = (change: Partial<SheetResource>): SheetResource =>
  ({
    ref: 'p/rage',
    name: 'Rage',
    classRef: null,
    featureRef: null,
    terms: [],
    maxByLevel: [],
    minimum: 0,
    recovery: [],
    manual: false,
    level: 1,
    spent: 1,
    maxOverride: null,
    shortRestGeneration: 0,
    longRestGeneration: 0,
    ...change,
  }) as SheetResource;

describe('trackerRows', () => {
  it('lists a pool with its pips and what is left', () => {
    const [row] = trackerRows({ ...sheetWith(), resources: [resource({ maxOverride: 3 })] });
    expect(row).toMatchObject({ name: 'Rage', max: 3, typed: false, text: '2/3' });
    expect(row.pips.map((pip) => pip.used)).toEqual([true, false, false]);
  });

  it('asks for a maximum the content cannot give', () => {
    const [row] = trackerRows({ ...sheetWith(), resources: [resource({ manual: true })] });
    expect(row.typed).toBe(true);
  });
});
