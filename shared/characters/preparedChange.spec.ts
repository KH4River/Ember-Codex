import { describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character, ClassChoice, ClassOptions } from '../models/Character';
import type { PreparedChange } from '../models/ContentPack';
import type { SheetData } from '../models/Sheet';
import { emptyCharacter } from './emptyCharacter';
import { applyPreparedChange, canChangePrepared, preparedChangeView } from './preparedChange';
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

function view(change: PreparedChange | null, picked: SpellSelection) {
  const context = { character, classes: [caster(change)], options: { 'test/caster': options } };
  return preparedChangeView(context, 'test/caster', picked, t);
}

describe('changing prepared spells after a long rest', () => {
  it('leaves every prepared spell free for a class that changes any number', () => {
    const shown = view('long_rest_any', holding('test/cure', 'test/bane'));
    expect(shown?.kept).toEqual(['test/light']);
    expect(shown?.changed).toBe(true);
  });

  it('locks the other stored spells once a class that changes one has given one up', () => {
    expect(view('long_rest_one', holding('test/bless', 'test/bane'))?.kept).toEqual(['test/light']);
    expect(view('long_rest_one', holding('test/cure', 'test/bane'))?.kept).toEqual([
      'test/light',
      'test/bane',
    ]);
  });

  it('is not offered to a class that changes a spell on gaining a level', () => {
    expect(view('level_up', holding('test/bless', 'test/bane'))).toBeNull();
    expect(view(null, holding('test/bless', 'test/bane'))).toBeNull();
  });

  it('has nothing to save until a spell changes', () => {
    expect(view('long_rest_any', holding('test/bane', 'test/bless'))?.changed).toBe(false);
  });

  it('keeps a spell in the book when it is no longer prepared', () => {
    const wizard = { ...character, spells: [row('test/bless', true), row('test/bane', true)] };
    const saved = applyPreparedChange(wizard, {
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
    const shown = preparedChangeView(
      {
        character: wizard,
        classes: [caster('long_rest_any', true)],
        options: { 'test/caster': options },
      },
      'test/caster',
      { cantrips: wizard.cantrips, spells: wizard.spells },
      t,
    );
    expect(shown?.book).toEqual(['test/cure']);
  });

  it('tells the sheet whether a class of the character changes spells on a rest', () => {
    const sheet = (preparedChange: PreparedChange | null) =>
      ({ classes: [{ preparedChange }] }) as unknown as SheetData;
    expect(canChangePrepared(sheet('long_rest_one'))).toBe(true);
    expect(canChangePrepared(sheet('level_up'))).toBe(false);
    expect(canChangePrepared(sheet(null))).toBe(false);
  });
});
