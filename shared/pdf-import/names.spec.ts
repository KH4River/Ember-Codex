import { describe, expect, it } from 'vitest';

import { looksMisread, nameNotes, nameWords, settleLines, withSettled } from './names';
import type { Line } from './types';

const line = (text: string, page = 4): Line => ({ text, page, indent: false, size: 12 });
const words = new Set(['lamp', 'tender', 's', 'tools', 'of', 'the', 'wick', 'gp']);

describe('looksMisread', () => {
  it.each(['Lamp Tender', "Lamp Tender's Tools", 'Tools of the Wick'])('trusts %s', (name) => {
    expect(looksMisread(name, words)).toBe(false);
  });

  it.each(['LAMP TEN DER', 'Lamp Tender;', 'L4mp', 'LaMP Tender'])('doubts %s', (name) => {
    expect(looksMisread(name, words)).toBe(true);
  });
});

describe('nameWords', () => {
  const lines = [line('ofthe ofthe ofthe'), line('sledge sledge sledge'), line('rker'), line('th th th')];
  const outline = [{ title: 'Goliath', page: 1, depth: 0 }];
  const real = nameWords({ pages: [], outline, scanned: true }, lines, new Set(['the']));

  it('holds what the bookmarks name and what the book uses often', () => {
    expect(real.has('goliath')).toBe(true);
    expect(real.has('sledge')).toBe(true);
  });

  it('leaves out rare words, short pieces and words run together', () => {
    expect(['rker', 'th', 'ofthe'].filter((word) => real.has(word))).toEqual([]);
  });

  it('trusts every word of a book that is not a scan', () => {
    expect(nameWords({ pages: [], outline: [] }, lines, new Set()).has('rker')).toBe(true);
  });
});

describe('settleLines', () => {
  const seen = new Map([[4, [line("LAMP TENDER'S TOOLS (5 GP)"), line('WICK')]]]);
  const settled = settleLines([line("LAMP TEN DER's Too u; (5 GP)"), line('WICK'), line('Zzyx Qwop')], words, seen, () => true);

  it('takes the nearest line of the second reading for a doubted one', () => {
    expect(settled).toEqual([{ page: 4, was: "LAMP TEN DER's Too u; (5 GP)", now: "LAMP TENDER'S TOOLS (5 GP)" }]);
  });

  it('leaves a line whose numbers the second reading does not share', () => {
    const other = new Map([[4, [line('LAMP TENDER (9 GP)')]]]);
    expect(settleLines([line('LAMP TEN DER (5 GP)')], words, other, () => true)).toEqual([]);
    expect(settleLines([line('LAMP TEN DER (S GP)')], words, other, () => true)).toHaveLength(1);
  });

  it('puts it in place of the line it settles, on that page only', () => {
    const was = "LAMP TEN DER's Too u; (5 GP)";
    expect(withSettled([line(was), line(was, 5)], settled).map((one) => one.text))
      .toEqual(["LAMP TENDER'S TOOLS (5 GP)", was]);
  });
});

describe('nameNotes', () => {
  it('names a doubted name, with its page', () => {
    expect(nameNotes({ name: 'Lamp Ten Der', field: 'features', page: 4 }, { words, settled: [] }))
      .toEqual([{ kind: 'misread-name', field: 'features', detail: 'Lamp Ten Der', page: 4 }]);
  });

  it('keeps the first reading where the second changed the letters', () => {
    const settled = [{ page: 4, was: 'LEVEL 3: LAMP TEN DFR', now: 'LEVEL 3: LAMP TENDER' }];
    expect(nameNotes({ name: 'Lamp Tender', field: 'name', page: 4 }, { words, settled }))
      .toEqual([{ kind: 'readers-differ', field: 'name', detail: '"LAMP TEN DFR"' }]);
    expect(nameNotes({ name: 'Lamp Tender', field: 'features', page: 4 }, { words, settled }))
      .toEqual([{ kind: 'ocr-corrected', field: 'features', detail: 'LAMP TEN DFR' }]);
  });

  it('knows a species by its traits heading', () => {
    const settled = [{ page: 4, was: '0RC TRAITS', now: 'ORC TRAITS' }];
    expect(nameNotes({ name: 'Orc', field: 'name', page: 4 }, { words, settled }))
      .toEqual([{ kind: 'readers-differ', field: 'name', detail: '"0RC"' }]);
  });

  it('has no doubt left where both read the same letters', () => {
    const settled = [{ page: 4, was: 'Q UILL (5 GP)', now: 'QUILL (5 GP)' }];
    expect(nameNotes({ name: 'Quill', field: 'name', page: 4 }, { words, settled })).toEqual([]);
  });
});
