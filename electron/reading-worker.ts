import { readFile } from 'node:fs/promises';

import type { PackFile } from '../shared/models/ContentPack';
import type { PackVocabulary } from '../shared/pdf-import/draftAll';
import { draftPack } from '../shared/pdf-import/draftPack';
import {
  pagesToAsk, spellsToReread, toReadings, type Answer, type AskKind, type EntryAsk, type PageAsk,
} from '../shared/pdf-import/readingPlan';
import { slug } from '../shared/pdf-import/prose';
import { knownWords } from '../shared/pdf-import/vocabulary';
import type { PdfBook } from '../shared/pdf-import/types';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';
import type { SavedDraft } from './draft-file';
import { openPdfPictures, type PdfPictures } from './pdf-pages';
import { askReadingModel } from './reading-model';
import type { WorkerMessage, WorkerRequest } from './reading-job';
import { startWitness, type Witness } from './witness';

/** Reads one rulebook in a process of its own, so the window never waits. */

const PROMPTS: Record<AskKind, string> = {
  traits: 'Text Recognition:',
  table: 'Table Recognition:',
  items: 'Table Recognition:',
  text: 'Text Recognition:',
  entry: 'Text Recognition:',
  witness: '',
};
/** One entry's picture, large enough that its small print reads well. */
const ENTRY_SCALE = 4;
/** A page's time before any has been read. */
const FIRST_GUESS_SECONDS = 120;

const send = (message: WorkerMessage): void => {
  process.send!(message);
};

process.once('message', (request: WorkerRequest) => {
  void read(request).then(
    (result) => send({ type: 'done', result }),
    (error: unknown) => send({ type: 'error', message: error instanceof Error ? error.message : String(error) }),
  );
});

async function read({ path, name, modelUrl }: WorkerRequest): Promise<Omit<SavedDraft, 'path'>> {
  const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
  const vocabulary = vocabularyOf(srd);
  const data = await readFile(path);
  const book = await readPdfBook(Buffer.from(data), (done, total) =>
    send({ type: 'progress', stage: 'opening', done, total }));
  send({ type: 'progress', stage: 'scripts', done: 0, total: 0 });
  let answers: Answer[] = [];
  let unread = 0;
  if (modelUrl) {
    const pictures = await openPdfPictures(data);
    try {
      const asks = await worthAsking(book, vocabulary, pictures);
      answers = await askModel(asks, pictures, modelUrl);
      unread = asks.length - answers.length;
      const again = spellsToReread(book, vocabulary, toReadings(answers));
      // Without the second reader every doubt simply stays.
      if (again.length > 0) {
        answers.push(...await readEntries(again, pictures, modelUrl));
      }
    } finally {
      await pictures.close();
    }
  }
  const source = { key: slug(name), name, version: '1', license: null, attribution: null };
  const { entries } = draftPack(book, vocabulary, source, toReadings(answers));
  const draft = { name, source, entries };
  return { draft, pageCount: book.pages.length, modelUsed: modelUrl !== null, unread };
}

function vocabularyOf(srd: PackFile): PackVocabulary {
  return {
    skills: (srd.skills ?? []).map((skill) => skill.key),
    items: (srd.items ?? []).map(({ key, name }) => ({ key, name })),
    feats: (srd.feats ?? []).map(({ key, name }) => ({ key, name })),
    spells: (srd.spells ?? []).map(({ key, name }) => ({ key, name })),
    tools: srd.tools ?? [],
    knownWords: knownWords(SRD_PACK_JSON),
  };
}

/** The pages the script doubts, and on a scan every page the model can check. */
async function worthAsking(book: PdfBook, vocabulary: PackVocabulary, pictures: PdfPictures): Promise<PageAsk[]> {
  const asks: PageAsk[] = [];
  for (const ask of pagesToAsk(book, vocabulary)) {
    if (ask.doubtful || await pictures.isScan(ask.page)) {
      asks.push(ask);
    }
  }
  return asks;
}

async function askModel(asks: PageAsk[], pictures: PdfPictures, modelUrl: string): Promise<Answer[]> {
  const answers: Answer[] = [];
  const started = Date.now();
  let each = FIRST_GUESS_SECONDS;
  for (const [done, { page, kind }] of asks.entries()) {
    if (done > 0) {
      each = (Date.now() - started) / 1000 / done;
    }
    const secondsLeft = Math.round(each * (asks.length - done));
    send({ type: 'progress', stage: 'model', done, total: asks.length, secondsLeft });
    // A page the model cannot answer is left to the script, and counted.
    const text = await askReadingModel(modelUrl, PROMPTS[kind], await pictures.png(page)).catch(() => null);
    if (text !== null) {
      answers.push({ page, kind, text });
    }
  }
  return answers;
}

/** Each entry's own picture, read by the model and by the second reader. One
 *  that either cannot read keeps its doubt. */
async function readEntries(asks: EntryAsk[], pictures: PdfPictures, modelUrl: string): Promise<Answer[]> {
  const witness = await startWitness().catch(() => null);
  if (!witness) {
    return [];
  }
  const answers: Answer[] = [];
  const started = Date.now();
  let each = FIRST_GUESS_SECONDS;
  try {
    for (const [done, ask] of asks.entries()) {
      if (done > 0) {
        each = (Date.now() - started) / 1000 / done;
      }
      const secondsLeft = Math.round(each * (asks.length - done));
      send({ type: 'progress', stage: 'model', done, total: asks.length, secondsLeft });
      answers.push(...await readEntry(ask, pictures, modelUrl, witness).catch(() => []));
    }
  } finally {
    await witness.stop();
  }
  return answers;
}

async function readEntry(
  { key, page, boxes }: EntryAsk, pictures: PdfPictures, modelUrl: string, witness: Witness,
): Promise<Answer[]> {
  const read: string[] = [];
  const seen: string[][] = [];
  for (const { page: on, ...box } of boxes) {
    const picture = await pictures.png(on, box, ENTRY_SCALE);
    read.push(await askReadingModel(modelUrl, PROMPTS.entry, picture));
    seen.push(await witness.read(picture));
  }
  // Each way of looking at the pieces is a reading of its own.
  const witnesses = seen[0]!.map((_, way) => seen.map((piece) => piece[way]).join('\n'));
  return [
    { page, kind: 'entry', key, text: read.join('\n') },
    ...witnesses.map((text): Answer => ({ page, kind: 'witness', key, text })),
  ];
}
