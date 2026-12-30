import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { PackFile, PackSpell } from '../shared/models/ContentPack';
import { draftAll, type PackVocabulary } from '../shared/pdf-import/draftAll';
import { spellsToReread, toReadings, type Answer } from '../shared/pdf-import/readingPlan';
import { textDifference } from '../shared/pdf-import/sameText';
import type { DraftSpell, PdfBook, Reread } from '../shared/pdf-import/types';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';
import { openPdfPictures, type PdfPictures } from './pdf-pages';
import { askReadingModel, startReadingModel } from './reading-model';
import { startWitness } from './witness';

/** Run by hand. Reads each spell of PDF_IMPORT_BOOK on its own and scores what
 *  that settles against the SRD. PDF_IMPORT_ANSWERS names the saved page
 *  answers, PDF_REREAD_OUT a folder for the pictures, readings and report.
 *  PDF_REREAD_MODEL names the model's folder; without it only saved readings
 *  are used. Spells already good are left out unless PDF_REREAD_EVERY is 1. */
const bookPath = process.env['PDF_IMPORT_BOOK'];
const answersPath = process.env['PDF_IMPORT_ANSWERS'];
const out = process.env['PDF_REREAD_OUT'];
const modelDirectory = process.env['PDF_REREAD_MODEL'];
const EVERY = process.env['PDF_REREAD_EVERY'] === '1';
const SCALE = Number(process.env['PDF_REREAD_SCALE'] ?? 4);

const letters = (name: string) => name.toLowerCase().replace(/\P{L}/gu, '');
/** Fields that say nothing of whether the reading is right. */
const UNSCORED = new Set(['key', 'name', 'classes', 'effects', 'actions']);

/** What the app would draft, with each spell's readings of its own. */
function drafter(vocabulary: PackVocabulary, book: PdfBook, answers: Answer[]) {
  return (entries: Map<string, Reread>): DraftSpell[] => {
    const { found } = draftAll(book, vocabulary, { ...toReadings(answers), entries });
    return found.spells.map(({ entry, ...rest }) => ({ ...rest, spell: entry as PackSpell }));
  };
}

async function pictures(spell: DraftSpell, book: PdfPictures): Promise<Buffer[]> {
  const images: Buffer[] = [];
  for (const [i, { page, ...box }] of (spell.boxes ?? []).entries()) {
    const image = await book.png(page, box, SCALE);
    await writeFile(join(out!, 'crops', `${spell.spell.key}-${i}.png`), image);
    images.push(image);
  }
  return images;
}

async function saved(path: string): Promise<Record<string, Reread>> {
  if (!existsSync(path)) {
    return {};
  }
  return JSON.parse(await readFile(path, 'utf8')) as Record<string, Reread>;
}

/** What differs from the SRD in one field, or null. The Handbook calls the SRD's
 *  GM the DM. */
function against(truth: PackSpell, field: string, value: unknown, words: Set<string>): string | null {
  const known = (truth as unknown as Record<string, unknown>)[field];
  if (field === 'description') {
    const parted = textDifference(String(known ?? '').replace(/\bGM\b/g, 'DM'), String(value ?? ''), words);
    if (!parted) {
      const [theirs, ours] = [known, value].map((text) => String(text ?? '').split('\n\n').length);
      return theirs === ours ? null : `${theirs} paragraphs in the SRD, ${ours} read`;
    }
    return `SRD "${parted.was.slice(0, 100)}" read "${parted.now.slice(0, 100)}"`;
  }
  if (JSON.stringify(known) === JSON.stringify(value)) {
    return null;
  }
  return `SRD ${JSON.stringify(known)?.slice(0, 100)} read ${JSON.stringify(value)?.slice(0, 100)}`;
}

describe('spells read on their own', () => {
  it.skipIf(!bookPath || !answersPath || !out)('are never settled wrong', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const truth = new Map((srd.spells ?? []).map((spell) => [letters(spell.name), spell]));
    const words = knownWords(SRD_PACK_JSON);
    const data = await readFile(bookPath!);
    const book = await readPdfBook(new Uint8Array(data));
    const vocabulary: PackVocabulary = {
      skills: (srd.skills ?? []).map((skill) => skill.key),
      items: (srd.items ?? []).map(({ key, name }) => ({ key, name })),
      feats: (srd.feats ?? []).map(({ key, name }) => ({ key, name })),
      spells: (srd.spells ?? []).map(({ key, name }) => ({ key, name })),
      tools: srd.tools ?? [],
      knownWords: words,
    };
    const answers = JSON.parse(await readFile(answersPath!, 'utf8')) as Answer[];
    const draft = drafter(vocabulary, book, answers);
    const before = draft(new Map());
    const byKey = new Map(before.map((one) => [one.spell.key, one]));
    const wanted = new Set(spellsToReread(book, vocabulary, toReadings(answers)).map((ask) => ask.key));
    const asked = before.filter((one) => (EVERY && one.boxes?.length) || wanted.has(one.spell.key));

    await mkdir(join(out!, 'crops'), { recursive: true });
    const file = join(out!, 'rereads.json');
    const rereads = await saved(file);
    if (modelDirectory) {
      const review = await openPdfPictures(data);
      const model = await startReadingModel(modelDirectory);
      expect(model).toBeTruthy();
      const witness = await startWitness();
      try {
        for (const spell of asked.filter((one) => !(one.spell.key in rereads))) {
          const read: string[] = [];
          const seen: string[][] = [];
          for (const image of await pictures(spell, review)) {
            read.push(await askReadingModel(model!.url, 'Text Recognition:', image));
            seen.push(await witness.read(image));
          }
          const witnesses = seen[0]!.map((_, way) => seen.map((piece) => piece[way]).join('\n'));
          rereads[spell.spell.key] = { read: read.join('\n'), witnesses };
          await writeFile(file, JSON.stringify(rereads, null, 1));
        }
      } finally {
        await witness.stop();
        model?.stop();
        await review.close();
      }
    }

    const used = new Map(asked.filter((one) => one.spell.key in rereads).map((one) => [one.spell.key, rereads[one.spell.key]!]));
    const after = draft(used);
    const report = after.flatMap((now) => {
      const was = byKey.get(now.spell.key);
      // An untouched draft is the same object's worth of JSON as before.
      if (!used.has(now.spell.key) || JSON.stringify(now) === JSON.stringify(was)) {
        return [];
      }
      const key = truth.get(letters(now.spell.name));
      const wrong = key ? Object.entries(now.spell).filter(([field]) => !UNSCORED.has(field))
        .flatMap(([field, value]) => {
          const parted = against(key, field, value, words);
          return parted ? [`${field}: ${parted}`] : [];
        }) : [];
      return [{ key: now.spell.key, page: now.page, status: now.status, was: was?.status,
        inSrd: key !== undefined, wrong, spell: now.spell, notes: now.notes }];
    });
    await writeFile(join(out!, 'report.json'), JSON.stringify(report, null, 1));
    const good = report.filter((one) => one.status === 'good');
    console.log(`read ${used.size}, confirmed ${report.length}, of them good ${good.length} `
      + `(${good.filter((one) => one.inSrd).length} in the SRD)`);
    console.log(`good: before ${before.filter((one) => one.status === 'good').length}, `
      + `after ${after.filter((one) => one.status === 'good').length} of ${after.length}`);
    for (const one of good.filter((entry) => entry.wrong.length > 0)) {
      console.log(`${one.key} p${one.page} ${one.wrong.join(' | ')}`);
    }
  }, 36_000_000);
});
