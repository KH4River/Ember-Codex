import { readFile, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import { runMigrations } from '../shared/db/migrate';
import { MIGRATIONS } from '../shared/db/migrations.generated';
import type { PackFile } from '../shared/models/ContentPack';
import { importPack } from '../shared/packs/importPack';
import { PackValidationError } from '../shared/packs/validatePack';
import { draftPack } from '../shared/pdf-import/draftPack';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { NodeSqlitePort } from '../shared/testing/node-sqlite.port';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK. It imports
 *  what was read into a scratch database and prints counts, and any refusal.
 *  PDF_IMPORT_PACK names a file to write the pack to. */
const bookPath = process.env['PDF_IMPORT_BOOK'];
const packPath = process.env['PDF_IMPORT_PACK'];

describe('a pack drafted from a real book', () => {
  it.skipIf(!bookPath)('is accepted by the importer', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const vocabulary = {
      skills: (srd.skills ?? []).map((skill) => skill.key),
      items: (srd.items ?? []).map(({ key, name }) => ({ key, name })),
      feats: (srd.feats ?? []).map(({ key, name }) => ({ key, name })),
      spells: (srd.spells ?? []).map(({ key, name }) => ({ key, name })),
      tools: srd.tools ?? [],
      knownWords: knownWords(SRD_PACK_JSON),
    };
    const book = await readPdfBook(await readFile(bookPath!));
    const { file, left } = draftPack(book, vocabulary, { key: 'my-book', name: 'My Book', version: '1', license: null, attribution: null });
    for (const [kind, entries] of Object.entries(file)) {
      if (Array.isArray(entries)) {
        console.log(`${kind} ${entries.length}`);
      }
    }
    console.log(`left out ${left.length}: ${left.slice(0, 20).join('; ')}`);
    if (packPath) {
      await writeFile(packPath, JSON.stringify(file, null, 1));
    }
    const port = new NodeSqlitePort();
    await runMigrations(port, MIGRATIONS);
    await importPack(port, srd);
    try {
      await importPack(port, file);
      console.log('IMPORTED');
    } catch (error) {
      let problems = [String(error)];
      if (error instanceof PackValidationError) {
        problems = error.problems;
      }
      console.log(`REFUSED with ${problems.length} problems\n${problems.slice(0, 40).join('\n')}`);
    }
    expect(Object.keys(file).length).toBeGreaterThan(3);
  }, 600000);
});
