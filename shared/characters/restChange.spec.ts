import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import type { PreparedChange } from '../models/ContentPack';
import type { SheetData } from '../models/Sheet';
import { emptyContent } from './creationSources';
import { emptyCharacter } from './emptyCharacter';
import { restChangeMoments } from './choiceChange';
import { applyRestChange, restChangeView } from './restChange';
import type { SpellSelection } from './spells';

const t = (message: MessageRef): string => translate(EN, message);

function caster(preparedChange: PreparedChange | null, book = false): ClassChoice {
  const features = [];
  if (book) {
    const choice = { key: 'book', kind: 'spellbook', choose: 6, counts: [], options: [] };
    features.push({
      ref: 'test/book',
      name: 'Spellbook',
      description: '',
      level: 1,
      grantedSpells: [],
      choices: [choice],
    });
  }
  return {
    ref: 'test/caster',
    name: 'Caster',
    skills: [],
    tools: [],
    skillChoice: null,
    toolChoice: null,
    armourTypes: [],
    weaponCategories: [],
    grantSlots: [],
    subclasses: [],
    cantripCounts: [{ level: 1, count: 2 }],
    preparedCounts: [{ level: 1, maxPrepared: 2 }],
    spellSlots: [{ level: 1, slotLevel: 1, count: 2 }],
    features,
    preparedChange,
  } as unknown as ClassChoice;
}

const spell = (ref: string, level: number) => ({ ref, name: ref, level });
const options = {
  feats: [],
  weapons: [],
  spells: [
    spell('test/light', 0),
    spell('test/bless', 1),
    spell('test/bane', 1),
    spell('test/cure', 1),
    spell('test/heal', 1),
  ],
} as unknown as ClassOptions;

const row = (ref: string, inSpellbook = false) => ({
  spell: ref,
  class: 'test/caster',
  prepared: true,
  inSpellbook,
});

const character: Character = {
  ...emptyCharacter('u'),
  classes: [{ class: 'test/caster', level: 1, subclass: null }],
  cantrips: [{ spell: 'test/light', class: 'test/caster' }],
  spells: [row('test/bless'), row('test/bane')],
};

const holding = (...refs: string[]): SpellSelection => ({
  cantrips: character.cantrips,
  spells: refs.map((ref) => row(ref)),
});

function shown(classChoice: ClassChoice, stored: Character, picked: SpellSelection) {
  const sources = {
    classes: [classChoice],
    content: emptyContent(),
    classOptions: { 'test/caster': options },
    speciesDetail: null,
  };
  return restChangeView(
    { character: stored, sources },
    { ...stored, ...picked },
    'long_rest',
    'test/caster',
    t,
  );
}

const view = (change: PreparedChange | null, picked: SpellSelection) =>
  shown(caster(change), character, picked);

describe('changing prepared spells after a long rest', () => {
  it('leaves every prepared spell free for a class that changes any number', () => {
    const changed = view('long_rest_any', holding('test/cure', 'test/bane'));
    expect(changed.caster?.kept).toEqual(['test/light']);
    expect(changed.changed).toBe(true);
  });

  it('locks the other stored spells once a class that changes one has given one up', () => {
    expect(view('long_rest_one', holding('test/bless', 'test/bane')).caster?.kept).toEqual(['test/light']);
    expect(view('long_rest_one', holding('test/cure', 'test/bane')).caster?.kept).toEqual([
      'test/light',
      'test/bane',
    ]);
  });

  it('is not offered to a class that changes a spell on gaining a level', () => {
    expect(view('level_up', holding('test/bless', 'test/bane')).caster).toBeNull();
    expect(view(null, holding('test/bless', 'test/bane')).caster).toBeNull();
  });

  it('has nothing to save until a spell changes', () => {
    expect(view('long_rest_any', holding('test/bane', 'test/bless')).changed).toBe(false);
  });

  it('keeps a spell in the book when it is no longer prepared', () => {
    const wizard = { ...character, spells: [row('test/bless', true), row('test/bane', true)] };
    const saved = applyRestChange(wizard, {
      ...wizard,
      cantrips: wizard.cantrips,
      spells: [row('test/bane', true), row('test/cure', true)],
    });
    expect(saved.spells).toContainEqual({ ...row('test/bless', true), prepared: false });
    expect(saved.spells).toHaveLength(3);
  });

  it('reads the book of a class that prepares from one', () => {
    const wizard: Character = {
      ...character,
      featureChoices: [
        { feature: 'test/book', choiceKey: 'book', pickNo: 1, payload: { spell: 'test/cure' } },
      ],
    };
    const picked = { cantrips: wizard.cantrips, spells: wizard.spells };
    const changed = shown(caster('long_rest_any', true), wizard, picked);
    expect(changed.caster?.book).toEqual(['test/cure']);
  });

  it('tells the sheet whether a class of the character changes spells on a rest', () => {
    const sheet = (preparedChange: PreparedChange | null) =>
      ({ classes: [{ preparedChange }], features: [] }) as unknown as SheetData;
    expect(restChangeMoments(sheet('long_rest_one'))).toEqual(['long_rest']);
    expect(restChangeMoments(sheet('level_up'))).toEqual([]);
    expect(restChangeMoments(sheet(null))).toEqual([]);
  });
});
