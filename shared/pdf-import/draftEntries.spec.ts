import { describe, expect, it } from 'vitest';

import { draftBackgrounds } from './draftBackgrounds';
import { draftItems, modelItems } from './draftItems';
import { draftMetamagics } from './draftOptions';
import { draftSpecies } from './draftSpecies';
import { NO_READINGS } from './readings';
import type { Line, PdfBook } from './types';

const book: PdfBook = { pages: [], outline: [] };
const line = (text: string, size = 10): Line => ({ text, page: 7, indent: true, size });

describe('draftSpecies', () => {
  it('ends the last trait where the next species begins', () => {
    const [read] = draftSpecies(book, [
      line('SPECIES DESCRIPTIONS', 20), line('EMBERFOLK TRAITS', 14),
      line('Creature Type: Humanoid'), line('Size: Medium'), line('Speed: 30 feet'),
      line('Glow. You shed light.'), line('Warmth. You feel no cold.'),
      line('ASH'), line('The ash people walked out of a fire long ago.'),
    ]);
    expect(read!.entry.features!.map((one) => one.description)).toEqual(['You shed light.', 'You feel no cold.']);
  });
});

describe('draftSpecies size', () => {
  it('offers both sizes where the book gives a choice', () => {
    const [read] = draftSpecies(book, [
      line('SPECIES DESCRIPTIONS', 20), line('EMBERFOLK TRAITS', 14), line('Creature Type: Humanoid'),
      line('Size: Medium (about 4-7 feet tall)'), line('or Small (about 2-4 feet tall)'), line('Speed: 30 feet'),
      line('Glow. You shed light.'),
    ]);
    const [size] = read!.entry.features!;
    expect(read!.entry.size).toBe('medium');
    expect(size!.choices).toEqual([{
      key: 'size', kind: 'feature_option', choose: 1,
      options: [{ feature: 'emberfolk-size-medium' }, { feature: 'emberfolk-size-small' }],
    }]);
    expect(size!.options!.map((one) => one.description)).toEqual(['You are a Medium creature.', 'You are a Small creature.']);
  });
});

describe('draftSpecies header', () => {
  const species = (...after: Line[]) => draftSpecies(book, [
    line('SPECIES DESCRIPTIONS', 20), line('EMBERFOLK TRAITS', 14), line('Creature Type: Humanoid'), ...after,
    line('Glow. You shed light.'),
  ])[0]!;

  it('doubts a speed that says more than a number', () => {
    expect(species(line('Size: Medium'), line('Speed: 30 feet, Fly 30 feet')).notes)
      .toContainEqual({ kind: 'unread-text', field: 'speed' });
  });

  it('doubts a line that stands between the header and the first trait', () => {
    const wings = { ...line('Wings. You can fly.'), indent: false };
    expect(species(line('Size: Medium'), line('Speed: 30 feet'), wings).notes)
      .toContainEqual({ kind: 'unread-text', field: 'features' });
  });

  it('takes the lead-in to the traits, however it is wrapped', () => {
    const read = species(line('Size: Medium'), line('Speed: 30 feet'),
      { ...line('As an Emberfolk, you have these'), indent: false }, { ...line('special traits.'), indent: false });
    expect(read.notes).toEqual([]);
  });

  it('offers no second size for a word that only holds one', () => {
    const read = species(line('Size: Medium (rarely smaller than 5 feet)'), line('Speed: 30 feet'));
    expect(read.entry.features!.map((one) => one.name)).toEqual(['Glow']);
  });
});

describe('draftMetamagics', () => {
  it('reads a cost whose colon the scan lost', () => {
    const read = draftMetamagics(book, [
      line('METAMAGIC OPTIONS', 16), line('DIM SPELL', 14), line('Cost: 2 Sorcery Points'), line('It dims.'),
      line('LOUD SPELL', 14), line('Cost 1Sorcery Point'), line('It is loud.'),
    ]);
    expect(read.map(({ entry }) => [entry.name, entry.cost, entry.description])).toEqual(
      [['Dim Spell', 2, 'It dims.'], ['Loud Spell', 1, 'It is loud.']]);
  });
});

describe('draftItems', () => {
  const table = [line('Item Weight Cost Item Weight Cost'), line('Wick 1 lb. 5 SP Oil Jar — 2 CP')];

  it('reads two columns of gear set on one line', () => {
    expect(draftItems(book, undefined, table).map(({ entry }) => [entry.name, entry.weight, entry.costCp]))
      .toEqual([['Wick', 1, 50], ['Oil Jar', 0, 2]]);
  });

  it('names a saddle listed by its kind', () => {
    const [saddle] = draftItems(book, undefined, [...table.slice(0, 1), line('Exotic 40 lb. 60 GP')]);
    expect(saddle!.entry).toMatchObject({ key: 'saddle-exotic', name: 'Saddle, Exotic' });
  });

  it('leaves out a row of a table with other numbers', () => {
    expect(draftItems(book, undefined, [...table, line('Raft 1 mph 1 3 — 50 GP')])).toHaveLength(2);
  });

  it('doubts gear with no text where its neighbours have one', () => {
    const read = draftItems(book, undefined, [...table, line('WICK (5 SP)', 14), line('It burns for an hour or for as long as you like.')]);
    expect(read.map(({ entry, status }) => [entry.name, status])).toEqual([['Wick', 'good'], ['Oil Jar', 'check']]);
  });
});

describe('armour', () => {
  it('keeps the Strength a suit asks for', () => {
    const itemRows = new Map([[7, ['Heavy Armor (10 Minutes)', 'Iron Coat 16 Str 13 Disadvantage 55 lb. 75 GP']]]);
    const [coat] = modelItems(book, { ...NO_READINGS, itemRows }, []);
    expect(coat!.entry.armour).toMatchObject({ baseAc: 16, strength: 13 });
  });
});

describe('draftBackgrounds', () => {
  const featOf = (feat: string) => draftBackgrounds(book, { skills: [], items: [] }, [
    line('EMBERWRIGHT', 14), line('Ability Scores: Strength, Wisdom, Charisma'), line(`Feat: ${feat}`),
  ])[0]!.entry.originFeats;

  it('keeps the spell list a feat is taken for', () => {
    expect(featOf('Magic Initiate (Cleric) (see chapter 5)')).toEqual(['srd-5.2.1/magic-initiate-cleric']);
  });

  it('drops the pointer to where a feat is printed', () => {
    expect(featOf('Alert (see chapter 5)')).toEqual(['srd-5.2.1/alert']);
  });
});

describe('draftSpecies on a reading that lost its chapter headings', () => {
  const on = (page: number, text: string) => ({ ...line(text), page });
  const read = (span?: number) => draftSpecies(book, [
    line('SPECIES DESCRIPTIONS', 20), line('EMBERFOLK TRAITS', 14), line('Creature Type: Humanoid'), line('Size: Medium'),
    line('Speed: 30 feet'), line('Glow. You shed light.'), on(8, 'Warmth. You feel no cold.'),
    on(9, 'Alert. You are never surprised.'),
  ], span)[0]!.entry.features!.map((one) => one.name);

  it('keeps every page unless told how far a species reaches', () => {
    expect(read()).toEqual(['Glow', 'Warmth', 'Alert']);
    expect(read(1)).toEqual(['Glow', 'Warmth']);
  });
});
