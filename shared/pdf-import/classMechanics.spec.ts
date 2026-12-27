import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import { textMechanics } from './classMechanics';

const feature = (level: number, name: string, description: string): PackFeature => ({ key: name, name, level, description });

describe('textMechanics', () => {
  it('counts the attacks the features grant', () => {
    expect(textMechanics([
      feature(5, 'Extra Attack', 'You can attack twice instead of once.'),
      feature(11, 'Two Extra Attacks', 'You can attack three times instead of once.'),
    ], 'none')).toEqual({ attackCounts: [{ level: 5, attacks: 2 }, { level: 11, attacks: 3 }] });
  });

  it.each([
    ['Whenever you finish a Long Rest, you can change your list ofprepared spells.', 'long_rest_any'],
    ['Whenever you finish a Long Rest, you can replace one spell on your list.', 'long_rest_one'],
    ['Whenever you finish a Long Rest, you can replace one of your cantrips.', 'level_up'],
  ])('reads when prepared spells change: %s', (text, preparedChange) => {
    expect(textMechanics([feature(1, 'Spellcasting', text)], 'full')).toEqual({ preparedChange });
  });
});
