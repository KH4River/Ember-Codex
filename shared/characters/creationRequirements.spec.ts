import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { ClassChoice } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { emptyContent } from './creationSources';
import { initialRules } from './creationRules';
import { missingRequirements, softFindings } from './creationRequirements';
import type { CreationSheet } from './creationSummary';

const en = (message: MessageRef): string => translate(EN, message);
const es = (message: MessageRef): string => translate(ES, message);

const champion = {
  ref: 'test/champion',
  name: 'Champion',
  unlockLevel: 3,
  skills: [],
  tools: [],
  grantedSpells: [],
  spells: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  spellcastingAbility: null,
};
const fighter = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  savingThrows: ['STR', 'CON'],
  skills: [],
  tools: [],
  skillChoice: null,
  toolChoice: null,
  subclasses: [champion],
  grantSlots: [],
  cantripCounts: [],
  preparedCounts: [],
  spellSlots: [],
  armourTypes: [],
  weaponCategories: [],
  multiclassPrereqs: [],
  features: [],
} as unknown as ClassChoice;

function sheet(change: Partial<CreationSheet> = {}): CreationSheet {
  return {
    classes: [fighter],
    content: emptyContent(),
    classOptions: {},
    speciesDetail: null,
    origins: { species: [], backgrounds: [] },
    rules: initialRules(),
    character: emptyCharacter('u'),
    ...change,
  };
}

const kitMissing = { ...emptyCharacter('u'), startingOptions: ['test/missing-kit'] };
const kitLine = 'the starting package "test/missing-kit" is not installed';

describe('missingRequirements', () => {
  it('words a missing subclass in the page language', () => {
    const character = {
      ...emptyCharacter('u'),
      classes: [{ class: fighter.ref, level: 3, subclass: null }],
    };
    expect(missingRequirements(sheet({ character }), en)).toContain('a subclass');
    expect(missingRequirements(sheet({ character }), es)).toContain('una subclase');
  });

  it('keeps a soft finding out of the blockers until strict rules are on', () => {
    expect(softFindings(sheet({ character: kitMissing }), en)).toContain(kitLine);
    expect(missingRequirements(sheet({ character: kitMissing }), en)).not.toContain(kitLine);
    const strict = sheet({
      character: kitMissing,
      rules: { ...initialRules(), strictRules: true },
    });
    expect(missingRequirements(strict, en)).toContain(kitLine);
  });
});
