import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import type { PackFile } from '../shared/models/ContentPack';
import { compareClasses } from '../shared/pdf-import/compareClasses';
import { draftClasses } from '../shared/pdf-import/draftClasses';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK. It prints
 *  counts, class names and feature names, never a book's text. */
const bookPath = process.env['PDF_IMPORT_BOOK'];

describe('class import on a real book', () => {
  it.skipIf(!bookPath)('reports how it does against the SRD classes', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const book = await readPdfBook(await readFile(bookPath!));
    const { classes } = draftClasses(book, { skills: (srd.skills ?? []).map((skill) => skill.key), items: srd.items ?? [] });
    for (const { class: drafted, status, notes } of classes) {
      const subclasses = (drafted.subclasses ?? []).map((s) => `${s.name} (${s.features?.length ?? 0})`);
      console.log(`${drafted.name}: ${status}, ${drafted.features?.length ?? 0} features; ${subclasses.join(', ')}`);
      console.log(`  ${notes.filter((note) => note.kind !== 'unread-text').map((n) => `${n.kind} ${n.detail ?? n.field}`).join(', ')}`);
    }
    console.log(JSON.stringify(compareClasses(classes, srd.classes ?? []), null, 1));
    expect(classes.length).toBeGreaterThan(0);
  }, 600000);
});
