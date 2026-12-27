import { describe, expect, it } from 'vitest';

import { validateStructure } from '../packs/validatePack';
import { draftPack } from './draftPack';
import type { PdfPage, TextRun } from './types';

const run = (text: string, y: number, height = 10): TextRun => ({ text, x: 60, y, height, width: 100 });
const page: PdfPage = {
  number: 1,
  width: 612,
  height: 792,
  runs: [
    run('Origin Feats', 740, 14),
    run('Lamp Tender', 720, 12),
    run('Origin Feat', 706),
    run('You mind the lamps of the town with great care and patience.', 692),
    run('A second line of plain body text, long enough to set the size.', 678),
  ],
};
const source = { key: 'lamps', name: 'Lamps', version: '1', license: null, attribution: null };

describe('draftPack', () => {
  const { file, left } = draftPack(
    { pages: [page], outline: [] }, { skills: [], items: [], feats: [], spells: [], tools: [], knownWords: new Set() }, source);

  it('builds a pack the validator accepts, from the entries read whole', () => {
    expect(file.feats!.map((feat) => feat.key)).toEqual(['lamp-tender']);
    expect(() => validateStructure(file)).not.toThrow();
    expect(left).toEqual([]);
  });

  it('leaves out the collections a book has none of', () => {
    expect(Object.keys(file).sort()).toEqual(['feats', 'format', 'formatVersion', 'source']);
  });
});
