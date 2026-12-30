import { describe, expect, it } from 'vitest';

import { draftSpells } from './draftSpells';
import { isConfirmed, readingLines } from './reread';
import type { PdfBook } from './types';

const WORDS = new Set(['a', 'ember', 'lance', 'of', 'embers', 'burns', 'the', 'target', 'it', 'does', 'not', 'glows', 'brightly']);
const read = 'A lance of embers burns the target.';

describe('isConfirmed', () => {
  const confirmed = (witness: string, layer: string, model = read, ...more: string[]) =>
    isConfirmed(model, { witnesses: [witness, ...more], text: layer }, WORDS);

  it('wants every word read again by one of the two other readers', () => {
    expect(confirmed(read, '')).toBe(true);
    expect(confirmed('', read)).toBe(true);
    expect(confirmed('A lance of embers burns tle', 'qq lanee of embers burns the target')).toBe(true);
    expect(confirmed('A lance of embers burns tle target.', 'A lance of embers burns tne target.')).toBe(false);
  });

  it('lets a further reading confirm a word but not count against one', () => {
    expect(confirmed('A lance of embers burns tle target.', 'A lance of embers burns tne target.', read, read)).toBe(true);
    expect(confirmed(read, read, read, `${read} It glows brightly.`)).toBe(true);
  });

  it('knows a one that was read as a letter', () => {
    expect(confirmed('Level I, ld6, O left.', '', 'Level 1, 1d6, 0 left.')).toBe(true);
  });

  it('is not put off by a word broken over two lines or by punctuation', () => {
    expect(confirmed('A lance of em-\nbers burns the target,', '')).toBe(true);
  });

  it('refuses a number or a sign that only the model read', () => {
    expect(confirmed('It burns 2d8.', 'It burns 2d8.', 'It burns 1d8.')).toBe(false);
    expect(confirmed('It gives a -2.', '', 'It gives a +2.')).toBe(false);
  });

  it('refuses a reading lacking a word both others have', () => {
    expect(confirmed('It does not burn.', 'It does not burn.', 'It does burn.')).toBe(false);
  });

  it('refuses a reading lacking a run of words either other has', () => {
    expect(confirmed(`${read} It glows brightly.`, read)).toBe(false);
    expect(confirmed(read, `It does glows ${read}`)).toBe(false);
  });

  it('refuses an empty reading', () => {
    expect(confirmed(read, read, '')).toBe(false);
  });
});

const page = ['EMBER LANCE', 'Level 3 Evocation (Wizard)', 'Casting Time: Action', 'Range: 60 feet',
  'Components: V, S', 'Duration: Instantaneous', read];
const scan = (texts: string[]): PdfBook => ({
  outline: [], scanned: true,
  pages: [{ number: 1, width: 612, height: 792,
    runs: texts.map((text, i) => ({ text, x: 55, y: 700 - i * 14, width: 200, height: 11 })) }],
});
const garbled = scan(page.map((text) => text.replace('60 feet', '6o feet').replace('target', 'tar get')));
const answers = (model: string, witness: string) => new Map([['ember-lance', { read: model, witnesses: [witness] }]]);

describe('readingLines', () => {
  const opening = (text: string) => readingLines(text, 1).filter((line) => line.indent).map((line) => line.text);

  it('joins the printed lines of a paragraph', () => {
    expect(opening('A lance burns the\ntarget.\nIt glows\nbrightly.\n\nThe target burns.'))
      .toEqual(['A lance burns the', 'The target burns.']);
  });

  it('takes a line for a paragraph where no sentence is broken over two', () => {
    expect(opening('A lance burns.\nIt glows.')).toEqual(['A lance burns.', 'It glows.']);
  });

  it('carries a sentence over from one column to the next', () => {
    expect(opening('A lance burns. The spell fails\nif the target glows.\nIt ends.'))
      .toEqual(['A lance burns. The spell fails', 'It ends.']);
  });

  it('opens a paragraph at a heading the model ran into the one before', () => {
    expect(opening('It ends. Cantrip Upgrade. It glows.')).toEqual(['It ends.', 'Cantrip Upgrade. It glows.']);
  });

  it('does not end a paragraph on an unfinished sentence', () => {
    expect(opening('The target has the\n\nBlinded condition.')).toEqual(['The target has the']);
  });

  it('keeps each bullet apart', () => {
    expect(opening('One of\nthese:\n· A lance\n· A veil')).toEqual(['One of', '· A lance', '· A veil']);
  });
});

describe('draftSpells with a spell read on its own', () => {
  it('says where a spell stands', () => {
    expect(draftSpells(scan(page), WORDS).spells[0]!.boxes).toMatchObject([{ page: 1, x: 0, width: 0.5 }]);
  });

  it('takes a confirmed reading in place of the garbled one', () => {
    const [before] = draftSpells(garbled, WORDS).spells;
    const [after] = draftSpells(garbled, WORDS, new Map(), answers(page.join('\n'), page.join('\n'))).spells;
    expect(before!.status).not.toBe('good');
    expect(after).toMatchObject({ status: 'good', notes: [], spell: { spellRange: '60 feet', description: read } });
  });

  it('keeps its draft where the reading is not confirmed, or is of another spell', () => {
    const [before] = draftSpells(garbled, WORDS).spells;
    const other = page.join('\n').replace('EMBER LANCE', 'GLASS VEIL');
    for (const reread of [answers(page.join('\n').replace('60', '90'), page.join('\n')), answers(other, other)]) {
      expect(draftSpells(garbled, WORDS, new Map(), reread).spells[0]).toEqual(before);
    }
  });
});
