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

describe('a saved feat that needs a feature', () => {
  const gate = { ref: 'test/hunter-style', name: 'Hunter Style', level: 2 };
  const hunter = { ...champion, unlockLevel: 1, features: [gate] };
  const ranger = {
    ...fighter,
    subclasses: [hunter],
    grantSlots: [{ level: 2, kind: 'fighting_style', opens: 1 }],
  } as unknown as ClassChoice;
  const voidWarrior = {
    ref: 'test/void-warrior',
    name: 'Void Warrior',
    category: 'fighting_style',
    prerequisites: [],
    featurePrereqs: [{ choose: 1, from: [{ ref: gate.ref, name: gate.name }] }],
  };
  const withSubclass = (subclass: string | null) =>
    sheet({
      classes: [ranger],
      classOptions: {
        [fighter.ref]: { feats: [voidWarrior], spells: [], weapons: [] },
      } as unknown as CreationSheet['classOptions'],
      character: {
        ...emptyCharacter('u'),
        classes: [{ class: fighter.ref, level: 2, subclass }],
        grantPicks: [
          { class: fighter.ref, level: 2, kind: 'fighting_style', pickNo: 1, feat: voidWarrior.ref, item: null },
        ],
      },
    });
  const line = 'feat "test/void-warrior" needs the feature "Hunter Style", or choose another';

  it('is reported once the subclass that gave the feature is gone', () => {
    expect(missingRequirements(withSubclass(null), en)).toContain(line);
  });

  it('is accepted while the character has the feature', () => {
    expect(missingRequirements(withSubclass(hunter.ref), en)).not.toContain(line);
  });
});

