import { describe, expect, it } from 'vitest';

import type { ClassChoice, FeatureDetail } from '../models/Character';
import { classRowView, keptFeature, readClassLevel } from './creationClass';

const classes = [
  { ref: 'pack/fighter', subclasses: [{ ref: 'pack/champion', unlockLevel: 3 }] },
  { ref: 'pack/plain', subclasses: [] },
] as unknown as ClassChoice[];

describe('creationClass', () => {
  it('says when the subclass opens until it has', () => {
    expect(classRowView(classes, 'pack/fighter', 1)).toEqual({ subclasses: [], unlockLevel: 3 });

    const open = classRowView(classes, 'pack/fighter', 3);
    expect(open.subclasses.map((entry) => entry.ref)).toEqual(['pack/champion']);
    expect(open.unlockLevel).toBeNull();
    expect(classRowView(classes, 'pack/plain', 1).unlockLevel).toBeNull();
    expect(classRowView(classes, null, 1)).toEqual({ subclasses: [], unlockLevel: null });
  });

  it('reads a whole level from 1 to 20', () => {
    expect(['0', '1', '20', '21', '2.5'].map(readClassLevel)).toEqual([null, 1, 20, null, null]);
  });

  it('keeps the feature being read while the class still has it', () => {
    const features = [{ ref: 'a' }, { ref: 'b' }] as FeatureDetail[];

    expect(keptFeature(features, undefined)).toBe('a');
    expect(keptFeature(features, 'b')).toBe('b');
    expect(keptFeature(features, 'gone')).toBe('a');
    expect(keptFeature([], 'b')).toBe('');
  });
});
