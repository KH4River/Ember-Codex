import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { ClassChoice } from '../models/Character';
import { emptyCharacter } from './emptyCharacter';
import { emptyContent } from './creationSources';
import { initialRules } from './creationRules';
import {
  derivedHp,
  draftName,
  footerStatus,
  identityLine,
  modeLabel,
  saveLabel,
  type CreationSheet,
} from './creationSummary';

const en = (message: MessageRef): string => translate(EN, message);

const fighter = {
  ref: 'test/fighter',
  name: 'Fighter',
  hitDie: 10,
  features: [],
  subclasses: [],
} as unknown as ClassChoice;
const wizard = {
  ref: 'test/wizard',
  name: 'Wizard',
  hitDie: 6,
  features: [],
  subclasses: [],
} as unknown as ClassChoice;

function sheet(change: Partial<CreationSheet> = {}): CreationSheet {
  return {
    classes: [fighter, wizard],
    content: emptyContent(),
    classOptions: {},
    speciesDetail: null,
    origins: {
      species: [{ ref: 'test/human', name: 'Human', variants: [] }],
      backgrounds: [{ ref: 'test/sage', name: 'Sage' }],
    },
    rules: initialRules(),
    character: emptyCharacter('u'),
    ...change,
  } as CreationSheet;
}

const built = {
  ...emptyCharacter('u'),
  species: 'test/human',
  background: 'test/sage',
  classes: [
    { class: fighter.ref, level: 2, subclass: null },
    { class: wizard.ref, level: 1, subclass: null },
  ],
};

describe('creation summary', () => {
  it('names species, background and classes in the identity line', () => {
    expect(identityLine(sheet({ character: built }))).toBe('Human · Sage · Fighter 2 / Wizard 1');
  });

  it('has no derived hit points while a class is not installed', () => {
    expect(derivedHp(sheet({ character: built, classes: [fighter] }))).toBeNull();
    expect(derivedHp(sheet({ character: built }))).toBeGreaterThan(0);
  });

  it('adds the hit points a species trait gives for each level', () => {
    const trait = {
      ref: 'test/toughness',
      name: 'Toughness',
      description: '',
      level: null,
      grantedSpells: [],
      hpPerLevel: 1,
    };
    const species = { features: [trait], variants: [] } as unknown as CreationSheet['speciesDetail'];
    const plain = derivedHp(sheet({ character: built })) ?? 0;

    expect(derivedHp(sheet({ character: built, speciesDetail: species }))).toBe(plain + 3);
  });

  it('says nothing can be saved without content', () => {
    const empty = sheet({ classes: [] });
    expect(footerStatus(empty, en)).toEqual({
      kind: 'noContent',
      text: en({ key: 'creation.installBeforeSave' }),
    });
  });

  it('lists what is still needed', () => {
    const status = footerStatus(sheet(), en);
    expect(status.kind).toBe('missing');
    expect(status.text).toContain('a name');
  });

  it('words the save button and the draft', () => {
    expect(saveLabel([], false, en)).toBe('Save character');
    expect(saveLabel(['x'], false, en)).toBe('Save with unresolved choices');
    expect(saveLabel(['x'], true, en)).toBe(en({ key: 'creation.saving' }));
    expect(draftName(emptyCharacter('u'), en)).toBe(en({ key: 'creation.draft.unnamed' }));
    expect(modeLabel(null, en)).toBe('');
    expect(modeLabel('premade', en)).toBe(en({ key: 'creation.mode.premade' }));
  });
});
