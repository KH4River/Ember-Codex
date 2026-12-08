import { describe, expect, it } from 'vitest';

import { validateStructure } from '../packs/validatePack';
import { draftSpells } from './draftSpells';
import type { PdfBook } from './types';

const bookOf = (...texts: string[]): PdfBook => ({
  outline: [],
  pages: [{ number: 1, width: 612, height: 792,
    runs: texts.map((text, i) => ({ text, x: 55, y: 700 - i * 14, width: 400, height: 11 })) }],
});
const spell = (header: string, duration = 'Instantaneous') => ['EMBER LANCE', header,
  'Casting Time: Action', 'Range: 60 feet', 'Components: V, S', `Duration: ${duration}`, 'A lance of embers.'];
const [good] = draftSpells(bookOf(...spell('Level 3 Evocation (Wizard)'))).spells;

describe('draftSpells', () => {
  it('grades a clean spell good', () => {
    expect(good).toMatchObject({ status: 'good', page: 1, notes: [],
      spell: { key: 'ember-lance', name: 'Ember Lance', spellLevel: 3, school: 'evocation',
        ritual: false, classes: ['srd-5.2.1/wizard'] } });
  });

  it('produces an entry the pack format accepts', () => {
    const file = { format: 'ember-codex.pack', formatVersion: 1,
      source: { key: 'book', name: 'Book', version: '1', license: null, attribution: null },
      spells: [good?.spell] };
    expect(() => validateStructure(file)).not.toThrow();
  });

  it('grades doubt as check and a gap as missing', () => {
    const check = draftSpells(bookOf(...spell('Level 1 Evocation (Bellwright)', 'lnstaritaneo•;s')));
    expect(check.spells[0]?.status).toBe('check');
    expect(check.spells[0]?.notes.map((n) => n.kind).sort()).toEqual(['unexpected-value', 'unknown-class']);
    const gap = draftSpells(bookOf('EMBER LANCE', 'Level 1 Evocation (Wizard)', 'Casting Time: Action'));
    expect(gap.spells[0]?.status).toBe('missing');
  });

  it('grades a repaired value good, keeping the note', () => {
    const [repaired] = draftSpells(bookOf(...spell('Level 1 Evocation (Wizard)', 'l minute'))).spells;
    expect(repaired).toMatchObject({ status: 'good', spell: { duration: '1 minute' },
      notes: [{ kind: 'ocr-corrected', field: 'duration' }] });
  });

  it('marks an older layout and keeps its ritual', () => {
    const [older] = draftSpells(bookOf(...spell('2nd-level illusion (ritual)'))).spells;
    expect(older).toMatchObject({ status: 'check', spell: { ritual: true },
      notes: [{ kind: 'older-layout', field: 'spellLevel' }] });
  });

  it('numbers a repeated name', () => {
    const twice = draftSpells(bookOf(...spell('Level 1 Evocation (Wizard)'), ...spell('Level 1 Evocation (Wizard)')));
    expect(twice.spells.map((s) => s.spell.key)).toEqual(['ember-lance', 'ember-lance-2']);
    expect(twice.spells[1]).toMatchObject({ status: 'check', notes: [{ kind: 'duplicate-key', field: 'key' }] });
  });

  it('gives an empty draft for a book with no text', () => {
    expect(draftSpells(bookOf())).toEqual({ spells: [], missed: [] });
  });
});
