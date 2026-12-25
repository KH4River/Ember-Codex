import { describe, expect, it } from 'vitest';

import type { CharacterFeatureChoice } from '../models/Character';
import { newPicks } from './changeableChoices';
import { changesAt } from './choiceChange';
import { emptyCharacter } from './emptyCharacter';

const pick = (pickNo: number, spell: string): CharacterFeatureChoice => ({
  feature: 'test/feature',
  choiceKey: 'cantrips',
  pickNo,
  payload: { spell },
});

describe('when a choice can change', () => {
  it.each([
    ['level_up', 'level_up', 'one'],
    ['level_up', 'long_rest', 'none'],
    ['long_rest_one', 'long_rest', 'one'],
    ['long_rest_any', 'long_rest', 'any'],
    ['long_rest_any', 'short_rest', 'none'],
    ['short_rest_one', 'short_rest', 'one'],
    ['short_rest_one', 'long_rest', 'one'],
    [null, 'long_rest', 'none'],
    [undefined, 'level_up', 'none'],
  ] as const)('%s at a %s changes %s', (change, moment, count) => {
    expect(changesAt(change, moment)).toBe(count);
  });

  it('finds the picks that are not stored yet', () => {
    const stored = [pick(1, 'test/light'), pick(2, 'test/mending')];
    const picks = [pick(1, 'test/light'), pick(2, 'test/guidance')];
    expect(newPicks({ ...emptyCharacter('test'), featureChoices: stored }, picks)).toEqual([pick(2, 'test/guidance')]);
  });
});
