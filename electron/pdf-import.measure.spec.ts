import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import type { PackFile } from '../shared/models/ContentPack';
import { compareSpells, type Comparison } from '../shared/pdf-import/compareSpells';
import { draftSpells } from '../shared/pdf-import/draftSpells';
import type { SpellDraft } from '../shared/pdf-import/types';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK. It prints
 *  counts and SRD spell keys, never text from the book. */
const bookPath = process.env['PDF_IMPORT_BOOK'];

function percentage(correct: number, compared: number): string {
  if (compared === 0) {
    return '0/0';
  }
  return `${correct}/${compared} (${((100 * correct) / compared).toFixed(1)}%)`;
}

function reportDraft({ spells, missed }: SpellDraft): void {
  const count = (status: string) => spells.filter((spell) => spell.status === status).length;
  console.log(`spells found: ${spells.length}`);
  console.log(`good ${count('good')}, check ${count('check')}, missing ${count('missing')}`);
  console.log(`bookmarked but not found: ${missed.length}`);
}

/** The bar the design is held to, per spell. */
function reportBar({ found, good, goodScored, goodWrong, goodWrongKeys }: Comparison['spells']): void {
  console.log(`good spells: ${percentage(good, found)}, bar: at least 70%`);
  console.log(`good but wrong: ${percentage(goodWrong, goodScored)}, bar: under 3%`);
  console.log(`  ${goodWrongKeys.join(', ')}`);
}

function reportComparison({ matched, unmatched, fields, good, spells }: Comparison): void {
  console.log(`SRD spells matched: ${matched}, unmatched: ${unmatched.length}`);
  console.log(`  unmatched: ${unmatched.join(', ')}`);
  for (const { field, correct, compared, wrongKeys } of fields) {
    console.log(`${field}: ${percentage(correct, compared)}  ${wrongKeys.slice(0, 10).join(', ')}`);
  }
  const total = (key: 'correct' | 'compared') => fields.reduce((sum, score) => sum + score[key], 0);
  console.log(`overall: ${percentage(total('correct'), total('compared'))}`);
  console.log(`good entries: ${percentage(good.correct, good.compared)}`);
  reportBar(spells);
}

describe('pdf import on a real book', () => {
  it.skipIf(!bookPath)('reports how it does against the SRD spells', async () => {
    const book = await readPdfBook(await readFile(bookPath!));
    const draft = draftSpells(book, knownWords(SRD_PACK_JSON));
    reportDraft(draft);
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    reportComparison(compareSpells(draft.spells, srd.spells ?? []));
    expect(draft.spells.length).toBeGreaterThan(0);
  }, 600000);
});
