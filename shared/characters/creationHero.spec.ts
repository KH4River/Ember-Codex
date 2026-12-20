import { describe, expect, it } from 'vitest';

import type { ClassChoice } from '../models/Character';
import { heroStartNotice } from './creationHero';

const classes = [
  {
    ref: 'srd/paladin',
    subclasses: [
      { ref: 'pack/ebon-blade', name: 'Oath of the Ebon Blade', recommendedLevel: 3 },
      { ref: 'srd/devotion', name: 'Oath of Devotion' },
      { ref: 'pack/plain', name: 'Plain' },
    ],
  },
] as unknown as ClassChoice[];

describe('heroStartNotice', () => {
  it('names the subclass and the level it usually starts at, below that level', () => {
    expect(heroStartNotice(classes, 'srd/paladin', 'pack/ebon-blade', 1)).toEqual({
      name: 'Oath of the Ebon Blade',
      level: 3,
    });
    expect(heroStartNotice(classes, 'srd/paladin', 'pack/ebon-blade', 2)?.level).toBe(3);
  });

  it('says nothing at or above the recommended level', () => {
    expect(heroStartNotice(classes, 'srd/paladin', 'pack/ebon-blade', 3)).toBeNull();
    expect(heroStartNotice(classes, 'srd/paladin', 'pack/ebon-blade', 12)).toBeNull();
  });

  it('says nothing for a subclass with no recommended level, or with no subclass', () => {
    expect(heroStartNotice(classes, 'srd/paladin', 'srd/devotion', 1)).toBeNull();
    expect(heroStartNotice(classes, 'srd/paladin', 'pack/plain', 1)).toBeNull();
    expect(heroStartNotice(classes, 'srd/paladin', null, 1)).toBeNull();
    expect(heroStartNotice(classes, null, 'pack/ebon-blade', 1)).toBeNull();
  });
});
