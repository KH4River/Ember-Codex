import type { AbilityCode } from '../models/ContentPack';
import type { CharacterClass, ClassChoice } from '../models/Character';

import {
  casterLevel,
  classPrereqText,
  multiclassRequirementProblems,
  prereqText,
} from './multiclass';

const fighter: ClassChoice = {
  ref: 'pack/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  slotRecovery: null,
  masteryCategories: [],
  armourTypes: [],
  multiclassPrereqs: [{ choose: 1, minScore: 13, from: ['STR', 'DEX'] }],
  spellcastingAbility: null,
  castingProgression: 'none',
  weaponCategories: [],
  features: [],
};

const paladin: ClassChoice = {
  ...fighter,
  ref: 'pack/paladin',
  name: 'Paladin',
  multiclassPrereqs: [
    { choose: 1, minScore: 13, from: ['STR'] },
    { choose: 1, minScore: 13, from: ['CHA'] },
  ],
};

const scores = (values: Partial<Record<AbilityCode, number>>): Record<AbilityCode, number> => ({
  STR: 10,
  DEX: 10,
  CON: 10,
  INT: 10,
  WIS: 10,
  CHA: 10,
  ...values,
});

const classes = (...refs: string[]): CharacterClass[] =>
  refs.map((ref) => ({ class: ref, level: 1, subclass: null }));

describe('multiclass prerequisites', () => {
  it('is silent for a single-class character and when the rule is off', () => {
    const single = classes('pack/fighter');

    expect(multiclassRequirementProblems(single, [fighter], scores({}), true)).toEqual([]);
    expect(
      multiclassRequirementProblems(
        classes('pack/fighter', 'pack/paladin'),
        [fighter, paladin],
        scores({}),
        false,
      ),
    ).toEqual([]);
  });

  it('passes a choice group when one of its abilities reaches the score', () => {
    expect(
      multiclassRequirementProblems(
        classes('pack/fighter', 'pack/paladin'),
        [fighter, paladin],
        scores({ DEX: 13, STR: 13, CHA: 13 }),
        true,
      ),
    ).toEqual([]);
  });

  it('names each class gate the character fails', () => {
    expect(
      multiclassRequirementProblems(
        classes('pack/fighter', 'pack/paladin'),
        [fighter, paladin],
        scores({ DEX: 12, STR: 12, CHA: 12 }),
        true,
      ),
    ).toEqual([
      'meet the Fighter multiclass requirement: STR or DEX 13',
      'meet the Paladin multiclass requirement: STR 13',
      'meet the Paladin multiclass requirement: CHA 13',
    ]);
  });

  it('describes a group and the class gate in words', () => {
    expect(prereqText({ choose: 1, minScore: 13, from: ['STR', 'DEX'] })).toBe(
      'STR or DEX 13',
    );
    expect(prereqText({ choose: 2, minScore: 13, from: ['STR', 'DEX', 'CON'] })).toBe(
      '2 of STR, DEX, CON at 13',
    );
    expect(classPrereqText(paladin)).toBe('STR 13; CHA 13');
  });
});

describe('caster level', () => {
  it('counts a half caster rounded up and a third caster rounded down', () => {
    expect(casterLevel([{ level: 5, progression: 'half' }])).toBe(3);
    expect(casterLevel([{ level: 5, progression: 'third' }])).toBe(1);
  });

  it('adds the casting classes and leaves Pact Magic out', () => {
    expect(
      casterLevel([
        { level: 3, progression: 'full' },
        { level: 2, progression: 'pact' },
        { level: 4, progression: 'none' },
      ]),
    ).toBe(3);
  });
});
