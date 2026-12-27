import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import type { PackFile } from '../shared/models/ContentPack';
import { compareEntries, type EntryComparison } from '../shared/pdf-import/compareEntries';
import { draftBackgrounds } from '../shared/pdf-import/draftBackgrounds';
import { draftFeats } from '../shared/pdf-import/draftFeats';
import { draftItems } from '../shared/pdf-import/draftItems';
import { draftMagicItems } from '../shared/pdf-import/draftMagicItems';
import { draftInvocations, draftMetamagics } from '../shared/pdf-import/draftOptions';
import { draftSpecies } from '../shared/pdf-import/draftSpecies';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK. It prints
 *  counts and SRD keys, never a book's text. */
const bookPath = process.env['PDF_IMPORT_BOOK'];

describe('entry import on a real book', () => {
  it.skipIf(!bookPath)('reports how each kind does against the SRD', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const book = await readPdfBook(await readFile(bookPath!));
    const vocabulary = {
      skills: (srd.skills ?? []).map((skill) => skill.key),
      items: (srd.items ?? []).map(({ key, name }) => ({ key, name })),
    };
    const entries = <T>(drafts: { entry: T }[]) => drafts.map((draft) => draft.entry);
    const reports: Record<string, EntryComparison> = {
      feats: compareEntries(entries(draftFeats(book, knownWords(SRD_PACK_JSON))), srd.feats ?? [],
        ['category', 'minLevel', 'repeatable', 'featurePrereqs', 'description']),
      species: compareEntries(entries(draftSpecies(book)), srd.species ?? [], ['size', 'speed']),
      backgrounds: compareEntries(entries(draftBackgrounds(book, vocabulary)), srd.backgrounds ?? [],
        ['abilities', 'originFeats', 'skills', 'tools', 'startingEquipment']),
      invocations: compareEntries(entries(draftInvocations(book)), srd.invocations ?? [],
        ['minLevel', 'repeatable', 'description']),
      metamagics: compareEntries(entries(draftMetamagics(book)), srd.metamagics ?? [],
        ['cost', 'resource', 'description']),
      items: compareEntries(entries(draftItems(book)), srd.items ?? [],
        ['weight', 'costCp', 'weapon', 'armour', 'ammunition', 'description']),
    };
    for (const [kind, report] of Object.entries(reports)) {
      const scores = Object.entries(report.fields).map(([field, s]) => `${field} ${s.right}/${s.compared}`);
      console.log(`\n== ${kind}: ${report.matched} matched, ${report.missed.length} missed, ${report.added.length} added`);
      console.log(scores.join(', '));
      console.log(`missed: ${report.missed.join(' ')}\nadded: ${report.added.slice(0, 30).join(' ')}`);
      for (const [field, score] of Object.entries(report.fields)) {
        if (score.wrong.length > 0) {
          console.log(`wrong ${field}: ${score.wrong.slice(0, 12).join(' ')}`);
        }
      }
    }
    console.log(`magic items drafted: ${draftMagicItems(book).length}`);
    expect(Object.keys(reports)).toHaveLength(6);
  }, 600000);
});
