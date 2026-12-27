import { describe, expect, it } from 'vitest';

import { findClasses } from './classEntries';
import type { Line } from './types';

const at = (size: number) => (text: string): Line => ({ text, page: 4, indent: false, size });
const body = at(10);
const feature = at(12);
const section = at(14);

const lines: Line[] = [
  at(18)('Lamplighter'),
  at(10.5)('Core Lamplighter Traits'),
  body('Hit Point Die D8 per Lamplighter level'),
  section('Lamplighter Class Features'),
  body('You gain these features.'),
  feature('Level 1: Kindle'),
  body('You light a flame.'),
  body('It is warm.'),
  feature('Level 2: Ward the'),
  feature('Dark'),
  body('You keep the dark away.'),
  section('Lamplighter Subclass: Ember'),
  section('Warden'),
  body('Keep the last light'),
  feature('Level 3: Banked Coals'),
  body('Your flame lasts.'),
  feature('Level 6: Flare'),
  body('It flares.'),
  section('Lamplighter Subclass: Wick Sage'),
  feature('Level 3: Long Wick'),
  body('It burns long.'),
  at(10.5)('CORE BE LLRIN G ER TRAITS'),
  body('Hit Point Die D10'),
  feature('LEVEL 1: T OLL'),
  body('You toll a bell.'),
];

describe('findClasses on a scanned book', () => {
  const small = at(8.5);
  const text = at(10.5);
  const [read] = findClasses([
    small('CORE BE LLRIN G ER TRAITS'),
    text('Hit Point Die Dl0'),
    small('LEVEL l: T OLL'),
    text('You toll a bell that carries a long way over the hills.'),
    text('It rings twice.'),
    small('LEVEL 2: ECHO'),
    text('The bell answers you, and everyone near you hears it.'),
    small('CHOIR OF BRASS'),
    text('Bells that sing.'),
    small('LEVEL 1: PEAL'),
    text('You ring them all.'),
  ], []);

  it('reads on past the level table inside a feature', () => {
    const [ringer] = findClasses([
      small('CORE BELLRINGER TRAITS'), text('Hit Point Die D10'),
      small('LEVEL 1: TOLL'), text('You toll a bell that carries a long way over the hills.'),
      small('BELLRINGER FEATURES'), text('1 +2 Toll'), text('19 +6 Epic Boon'), text('20 +6 Peal'),
      text('It rings on after the table, for as long as you like.'),
      small('LEVEL 2: ECHO'), text('The bell answers you.'),
    ], []);
    expect(ringer!.features.map(({ name, body: read }) => [name, read.map((line) => line.text)])).toEqual([
      ['Toll', ['You toll a bell that carries a long way over the hills.',
        'It rings on after the table, for as long as you like.']],
      ['Echo', ['The bell answers you.']],
    ]);
  });

  it('finds headings set in capitals, smaller than the text', () => {
    expect(read!.features.map(({ level, name }) => [level, name])).toEqual([[1, 'T Oll'], [2, 'Echo']]);
    expect(read!.features[0]!.body.map((line) => line.text)).toHaveLength(2);
    expect(read!.subclasses.map((subclass) => subclass.name)).toEqual(['Choir of Brass']);
  });
});

describe('findClasses', () => {
  const [lamp, bell] = findClasses(lines, [{ title: 'Toll', page: 4, depth: 3 }]);

  it('names each class from its core traits heading', () => {
    expect([lamp!.name, bell!.name]).toEqual(['Lamplighter', 'Bellringer']);
    expect(lamp!.traits.map((line) => line.text)).toEqual(['Hit Point Die D8 per Lamplighter level']);
  });

  it('gives each feature its level, name and text', () => {
    expect(lamp!.features.map(({ level, name }) => [level, name]))
      .toEqual([[1, 'Kindle'], [2, 'Ward the Dark']]);
    expect(lamp!.features[0]!.body.map((line) => line.text)).toEqual(['You light a flame.', 'It is warm.']);
    expect(lamp!.features[1]!.body.map((line) => line.text)).toEqual(['You keep the dark away.']);
  });

  it('opens a subclass when the level goes down, named by the heading before it', () => {
    expect(lamp!.subclasses.map((subclass) => subclass.name)).toEqual(['Ember Warden', 'Wick Sage']);
    expect(lamp!.subclasses[0]!.features.map((f) => f.name)).toEqual(['Banked Coals', 'Flare']);
  });

  it('takes the spelling of a bookmark with the same letters', () => {
    expect(bell!.features[0]!.name).toBe('Toll');
  });
});
