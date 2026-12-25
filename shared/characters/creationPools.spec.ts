import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice } from '../models/Character';
import {
  availableClasses,
  backgroundFeatureChoices,
  classFeatureChoices,
  featFeatureChoices,
  speciesFeatureChoices,
  maxSpellLevelFor,
  offeredOriginFeats,
  ownedProficiencies,
  prerequisiteHint,
  showsSpells,
} from './creationPools';
import { emptyContent, type CreationSources } from './creationSources';
import { emptyCharacter } from './emptyCharacter';

const t = (message: MessageRef): string => translate(EN, message);

function classChoice(ref: string, patch: Partial<ClassChoice> = {}): ClassChoice {
  return {
    ref,
    name: ref,
    subclasses: [],
    features: [],
    spellSlots: [],
    cantripCounts: [],
    preparedCounts: [],
    multiclassPrereqs: [{ from: ['STR'], minScore: 13, choose: 1 }],
    ...patch,
  } as unknown as ClassChoice;
}

const sources: CreationSources = {
  classes: [
    classChoice('pack/fighter'),
    classChoice('pack/wizard', { spellSlots: [{ level: 1, slotLevel: 1, count: 2 }] }),
  ],
  content: {
    ...emptyContent(),
    backgrounds: [
      { ref: 'pack/bg', originFeats: [] },
    ] as unknown as CreationSources['content']['backgrounds'],
    originFeats: [
      { ref: 'pack/alert', name: 'Alert' },
      { ref: 'pack/tough', name: 'Tough' },
    ],
  },
  classOptions: {},
  speciesDetail: null,
};

const fighter = { class: 'pack/fighter', level: 1, subclass: null };
const wizard = { class: 'pack/wizard', level: 1, subclass: null };

function character(patch: Partial<Character>): Character {
  return { ...emptyCharacter('uuid'), background: 'pack/bg', ...patch };
}

describe('creationPools', () => {
  it('offers a chosen class to its own row only', () => {
    const two = character({ classes: [fighter, wizard] });

    expect(availableClasses(sources, two, 1).map((entry) => entry.ref)).toEqual(['pack/wizard']);
  });

  it('hints at the prerequisite only once a second class is there', () => {
    expect(prerequisiteHint(sources, character({ classes: [fighter] }), fighter, t)).toBeNull();
    expect(
      prerequisiteHint(sources, character({ classes: [fighter, wizard] }), fighter, t)
    ).toContain('13');
  });

  it('shows spells only where there is something to choose', () => {
    expect(showsSpells(sources, fighter)).toBe(false);
    expect(showsSpells(sources, wizard)).toBe(true);
    expect(maxSpellLevelFor(sources, wizard)).toBe(1);
  });

  it('does not offer the background a feat the species gave', () => {
    const species = character({ originFeats: [{ feat: 'pack/alert', origin: 'species' }] });
    const both = character({
      originFeats: [
        { feat: 'pack/alert', origin: 'species' },
        { feat: 'pack/alert', origin: 'background' },
      ],
    });

    expect(offeredOriginFeats(sources, species).map((feat) => feat.ref)).toEqual(['pack/tough']);
    expect(offeredOriginFeats(sources, both)).toHaveLength(2);
  });

  it('keeps each origin from offering the other one its feat', () => {
    const both = character({
      originFeats: [
        { feat: 'pack/alert', origin: 'species' },
        { feat: 'pack/tough', origin: 'background' },
      ],
    });

    expect(speciesFeatureChoices(sources, both).excludedFeats).toEqual(['pack/tough']);
    expect(backgroundFeatureChoices(sources, both).excludedFeats).toEqual(['pack/alert']);
    expect(featFeatureChoices(sources, both).excludedFeats).toEqual([]);
  });

  it('does not call a skill owned by a feature when it is only raised to Expertise', () => {
    const rogue = classChoice('pack/rogue', {
      features: [
        {
          ref: 'pack/expertise',
          name: 'Expertise',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [{ key: 'expertise', kind: 'skill_expertise', choose: 1, counts: [], options: [] }],
        },
        {
          ref: 'pack/skilled',
          name: 'Skilled',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [{ key: 'skill', kind: 'skill', choose: 1, counts: [], options: [] }],
        },
      ],
    });
    const withClass = { ...sources, classes: [rogue] };
    const raised = character({
      classes: [{ class: 'pack/rogue', level: 1, subclass: null }],
      featureChoices: [
        { feature: 'pack/expertise', choiceKey: 'expertise', pickNo: 1, payload: { skill: 'pack/stealth' } },
        { feature: 'pack/skilled', choiceKey: 'skill', pickNo: 1, payload: { skill: 'pack/arcana' } },
      ],
    });

    expect(ownedProficiencies(withClass, raised).skills).toEqual(['pack/arcana']);
  });

  it('keeps a skill owned when another feature chose it and Expertise raises it', () => {
    const rogue = classChoice('pack/rogue', {
      features: [
        {
          ref: 'pack/expertise',
          name: 'Expertise',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [{ key: 'expertise', kind: 'skill_expertise', choose: 1, counts: [], options: [] }],
        },
        {
          ref: 'pack/skilled',
          name: 'Skilled',
          description: '',
          level: 1,
          grantedSpells: [],
          choices: [{ key: 'skill', kind: 'skill', choose: 1, counts: [], options: [] }],
        },
      ],
    });
    const withClass = { ...sources, classes: [rogue] };
    const raised = character({
      classes: [{ class: 'pack/rogue', level: 1, subclass: null }],
      featureChoices: [
        { feature: 'pack/expertise', choiceKey: 'expertise', pickNo: 1, payload: { skill: 'pack/arcana' } },
        { feature: 'pack/skilled', choiceKey: 'skill', pickNo: 1, payload: { skill: 'pack/arcana' } },
      ],
    });

    expect(ownedProficiencies(withClass, raised).skills).toEqual(['pack/arcana']);
  });

  it('counts a class choice by the class level and a feat choice by the total', () => {
    const two = character({ classes: [{ ...fighter, level: 3 }, wizard] });

    expect(classFeatureChoices(sources, two, wizard).level).toBe(1);
    expect(featFeatureChoices(sources, two).level).toBe(4);
    expect(classFeatureChoices(sources, two, wizard).maxSpellLevel).toBe(1);
  });
});
