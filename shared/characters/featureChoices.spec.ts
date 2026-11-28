import { describe, expect, it } from 'vitest';

import type { Character, FeatureDetail } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { expectedCount, featureChoiceProblems } from './featureChoices';

const character = (overrides: Partial<Character> = {}): Character => ({
  ...emptyCharacter('8b1f0000-0000-4000-8000-000000000001', 'Thia'),
  classes: [{ class: 'pack/rogue', level: 1, subclass: null }],
  skills: [{ skill: 'pack/stealth', proficient: true, expertise: false }],
  ...overrides,
});

const feature = (overrides: Partial<FeatureDetail> = {}): FeatureDetail => ({
  ref: 'pack/rogue-expertise',
  name: 'Expertise',
  description: '',
  level: 1,
  grantedSpells: [],
  choices: [
    {
      key: 'expertise',
      kind: 'skill_expertise',
      choose: 2,
      counts: [
        { level: 1, count: 2 },
        { level: 6, count: 4 },
      ],
      options: [],
    },
  ],
  ...overrides,
});

describe('feature choice validation', () => {
  it('reads the cumulative count at the reached level', () => {
    const choice = feature().choices![0];
    expect(expectedCount(choice, 1)).toBe(2);
    expect(expectedCount(choice, 6)).toBe(4);
  });

  it('warns when the expected picks are missing', () => {
    const result = featureChoiceProblems(character(), [
      { feature: feature(), level: 1 },
    ]);
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/needs 2 pick/)])
    );
  });

  it('keeps an out-of-pool pick and warns', () => {
    const picked = character({
      featureChoices: [
        {
          feature: 'pack/rogue-expertise',
          choiceKey: 'expertise',
          pickNo: 1,
          payload: { skill: 'pack/stealth' },
        },
        {
          feature: 'pack/rogue-expertise',
          choiceKey: 'expertise',
          pickNo: 2,
          payload: { skill: 'pack/arcana' },
        },
      ],
    });
    const withPool = feature({
      choices: [
        {
          key: 'expertise',
          kind: 'skill_expertise',
          choose: 2,
          counts: [],
          options: [
            { kind: 'skill', ref: 'pack/stealth', name: 'Stealth', description: null, text: null },
          ],
        },
      ],
    });
    const result = featureChoiceProblems(picked, [{ feature: withPool, level: 1 }]);
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/outside its pool/)])
    );
  });
});
