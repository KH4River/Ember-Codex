import { describe, expect, it } from 'vitest';

import type { Character, CharacterFeatureChoice, FeatureDetail } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import {
  expectedCount,
  featureChoiceProblems,
  featureChoiceProjections,
  syncFeatureChoices,
} from './featureChoices';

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

  it('accepts the child feature a feature_option choice offers', () => {
    const picked = character({
      featureChoices: [
        {
          feature: 'pack/divine-order',
          choiceKey: 'order',
          pickNo: 1,
          payload: { feature: 'pack/protector' },
        },
      ],
    });
    const order = feature({
      ref: 'pack/divine-order',
      name: 'Divine Order',
      choices: [
        {
          key: 'order',
          kind: 'feature_option',
          choose: 1,
          counts: [],
          options: [
            {
              kind: 'feature_option',
              ref: 'pack/protector',
              name: 'Protector',
              description: null,
              text: null,
            },
          ],
        },
      ],
    });

    expect(featureChoiceProblems(picked, [{ feature: order, level: 1 }]).warnings).toEqual([]);
  });

  it('accepts the Origin feat a child option names', () => {
    const picked = character({
      featureChoices: [
        {
          feature: 'pack/human-versatile',
          choiceKey: 'origin-feat',
          pickNo: 1,
          payload: { feat: 'pack/alert' },
        },
      ],
    });
    const versatile = feature({
      ref: 'pack/human-versatile',
      name: 'Versatile',
      choices: [
        {
          key: 'origin-feat',
          kind: 'origin_feat',
          choose: 1,
          counts: [],
          options: [
            { kind: 'origin_feat', ref: 'pack/alert', name: 'Alert', description: null, text: null },
          ],
        },
      ],
    });

    expect(featureChoiceProblems(picked, [{ feature: versatile, level: 1 }]).warnings).toEqual([]);
  });
});

describe('feature choice projections', () => {
  const pick = (choiceKey: string, skill: string): CharacterFeatureChoice => ({
    feature: 'pack/rogue-expertise',
    choiceKey,
    pickNo: 1,
    payload: { skill },
  });

  it('raises expertise only for a skill_expertise pick', () => {
    const projected = featureChoiceProjections(
      [pick('expertise', 'pack/stealth'), pick('practice', 'pack/arcana')],
      [feature()],
    );

    expect(projected.skills).toEqual(['pack/stealth', 'pack/arcana']);
    expect(projected.expertise).toEqual(['pack/stealth']);
  });

  it('finds a child feature choice through the parent it sits under', () => {
    const child = feature({
      ref: 'pack/thaumaturge',
      choices: [
        {
          key: 'gift',
          kind: 'skill_expertise',
          choose: 1,
          counts: [],
          options: [],
        },
      ],
    });
    const parent = feature({
      ref: 'pack/divine-order',
      choices: [
        {
          key: 'order',
          kind: 'feature_option',
          choose: 1,
          counts: [],
          options: [
            { kind: 'feature_option', ref: 'pack/thaumaturge', name: 'Thaumaturge', description: null, text: null },
          ],
        },
      ],
      options: [child],
    });

    const projected = featureChoiceProjections(
      [
        {
          feature: 'pack/thaumaturge',
          choiceKey: 'gift',
          pickNo: 1,
          payload: { skill: 'pack/stealth' },
        },
      ],
      [parent],
    );

    expect(projected.expertise).toEqual(['pack/stealth']);
  });

  it('reads the spell and book picks a feature declares', () => {
    const spellcaster = feature({
      ref: 'pack/spellcasting',
      choices: [
        { key: 'cantrip', kind: 'spell', choose: 1, counts: [], options: [] },
        { key: 'spellbook', kind: 'spellbook', choose: 2, counts: [], options: [] },
      ],
    });

    const projected = featureChoiceProjections(
      [
        {
          feature: 'pack/spellcasting',
          choiceKey: 'cantrip',
          pickNo: 1,
          payload: { spell: 'pack/guidance' },
        },
        {
          feature: 'pack/spellcasting',
          choiceKey: 'spellbook',
          pickNo: 1,
          payload: { spell: 'pack/shield' },
        },
      ],
      [spellcaster],
    );

    expect(projected.spellPicks).toEqual([
      { feature: 'pack/spellcasting', spell: 'pack/guidance', kind: 'spell' },
      { feature: 'pack/spellcasting', spell: 'pack/shield', kind: 'spellbook' },
    ]);
  });

  it('does not treat an unknown choice kind as a spell pick', () => {
    const unknown = feature({
      choices: [
        { key: 'gift', kind: 'arcane_gift', choose: 1, counts: [], options: [] },
      ],
    });

    const projected = featureChoiceProjections(
      [
        {
          feature: 'pack/rogue-expertise',
          choiceKey: 'gift',
          pickNo: 1,
          payload: { spell: 'pack/guidance' },
        },
      ],
      [unknown],
    );

    expect(projected.spellPicks).toEqual([]);
  });
});

describe('feature choice sync', () => {
  const pick = (pickNo: number): CharacterFeatureChoice => ({
    feature: 'pack/rogue-expertise',
    choiceKey: 'expertise',
    pickNo,
    payload: { skill: 'pack/stealth' },
  });

  it('keeps a legal pick', () => {
    const picked = character({ featureChoices: [pick(1), pick(2)] });
    const result = syncFeatureChoices(picked.featureChoices, [
      { feature: feature(), level: 1 },
    ]);
    expect(result.choices).toHaveLength(2);
    expect(result.removed).toEqual([]);
  });

  it('drops the picks a lower level no longer opens', () => {
    const picked = character({
      featureChoices: [pick(1), pick(2), pick(3), pick(4)],
    });
    const result = syncFeatureChoices(picked.featureChoices, [
      { feature: feature(), level: 1 },
    ]);
    expect(result.choices.map((entry) => entry.pickNo)).toEqual([1, 2]);
    expect(result.removed.map((entry) => entry.pickNo)).toEqual([3, 4]);
  });

  it('drops a pick whose feature the character no longer has', () => {
    const order = feature({
      ref: 'pack/divine-order',
      name: 'Divine Order',
      choices: [
        {
          key: 'order',
          kind: 'feature_option',
          choose: 1,
          counts: [],
          options: [],
        },
      ],
    });
    const picked = character({
      featureChoices: [
        {
          feature: order.ref,
          choiceKey: 'order',
          pickNo: 1,
          payload: { feature: 'pack/protector' },
        },
        pick(1),
      ],
    });
    const result = syncFeatureChoices(picked.featureChoices, [
      { feature: feature(), level: 1 },
    ]);
    expect(result.choices).toHaveLength(1);
    expect(result.removed.map((entry) => entry.feature)).toEqual([order.ref]);
  });

  it('drops a pick outside every scope', () => {
    const picked = character({
      featureChoices: [
        {
          feature: 'pack/hand-edited',
          choiceKey: 'expertise',
          pickNo: 1,
          payload: { skill: 'pack/stealth' },
        },
      ],
    });
    const result = syncFeatureChoices(picked.featureChoices, [
      { feature: feature(), level: 1 },
    ]);
    expect(result.choices).toEqual([]);
    expect(result.removed).toHaveLength(1);
  });
});
