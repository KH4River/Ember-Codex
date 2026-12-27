import { draftAll, type Drafted, type PackVocabulary } from './draftAll';
import { levelTable, tableRowsOf, textLines, traitLines } from './modelTables';
import { squeeze } from './prose';
import { NO_READINGS, type Readings } from './readings';
import { tableRows } from './tableRows';
import type { DraftClass, DraftNote, NoteKind, PdfBook, PdfPage } from './types';

/** Doubts about what the app can hold, or already settled, that reading the
 *  page again would not change. */
const BEYOND_READING = new Set<NoteKind>(['unmapped-mechanic', 'ocr-corrected', 'unread-text', 'older-layout']);

interface Doubted { page: number; notes: DraftNote[] }

export type AskKind = 'traits' | 'table' | 'items' | 'text';
/** A page the model can help with, and whether the script already doubts it. */
export interface PageAsk { page: number; kind: AskKind; doubtful: boolean }
export interface Answer { page: number; kind: AskKind; text: string }

const TRAIT_FIELDS = ['hitDie', 'savingThrows', 'skillChoice', 'weaponCategories', 'armourTypes', 'startingEquipment'];
const TABLE_FIELDS = ['table', 'spellSlots', 'spellcastingAbility', 'features'];
/** A weapon or armour table has at least this many rows of damage or armour. */
const ITEM_ROWS = 5;
const ITEM_ROW = /bludgeoning|piercing|slashing|disadvantage|\+dexmodifier/;

export function pagesToAsk(book: PdfBook, vocabulary: PackVocabulary): PageAsk[] {
  const { found, classes, missed } = draftAll(book, vocabulary, NO_READINGS);
  // A spell the bookmarks name and nothing read is the most in doubt.
  const unread = missed.map(({ page }): Doubted => ({ page, notes: [{ kind: 'not-found', field: 'entry' }] }));
  const { classes: _, ...entries } = found;
  const kinds: Doubted[][] = [...Object.values(entries), [...found.spells, ...unread]];
  const text = new Set([
    ...textPages(kinds.map((kind) => [...kind].sort((a, b) => a.page - b.page))),
    ...misreadNames(Object.values(found).flat()),
  ]);
  const prose = featurePages(classes).filter((page) => !text.has(page));
  // The traits are read from the same text, so one reading serves both.
  const forClasses = classPages(classes).map((ask) =>
    ({ ...ask, doubtful: ask.doubtful || (ask.kind === 'traits' && text.has(ask.page)) }));
  const shared = new Set(forClasses.filter((ask) => ask.kind === 'traits').map((ask) => ask.page));
  const plain = [
    ...[...text].map((page): PageAsk => ({ page, kind: 'text', doubtful: true })),
    ...prose.map((page): PageAsk => ({ page, kind: 'text', doubtful: false })),
  ];
  return [
    ...forClasses,
    ...itemPages(book, found.items),
    ...plain.filter(({ page }) => !shared.has(page)).sort((a, b) => a.page - b.page),
  ];
}

/** The pages holding a name that looks misread, of any kind of entry. */
function misreadNames(entries: Doubted[]): number[] {
  return entries.flatMap(({ notes }) => notes).flatMap(({ kind, page }) => {
    if (kind !== 'misread-name' || page === undefined) {
      return [];
    }
    return [page];
  });
}

/** The pages of the entries a second reading could settle. The last
 *  entry to start on a page may run on to the next. */
function textPages(kinds: Doubted[][]): number[] {
  return kinds.flatMap((entries) => entries.flatMap(({ page, notes }, i) => {
    if (notes.every((note) => BEYOND_READING.has(note.kind))) {
      return [];
    }
    if (entries[i + 1]?.page === page) {
      return [page];
    }
    return [page, page + 1];
  }));
}

/** The pages of the classes' features, the last of which may run on. Only a
 *  scan's need a second reading. */
function featurePages(classes: DraftClass[]): number[] {
  const pages = classes.flatMap(({ named }) => named.flatMap(({ page }, i) => {
    if (page === undefined || named[i + 1]?.page === page) {
      return [page];
    }
    return [page, page + 1];
  }));
  return [...new Set(pages.filter((page) => page !== undefined))];
}

function classPages(classes: DraftClass[]): PageAsk[] {
  return classes.flatMap(({ notes, traitsPage, tablePage }): PageAsk[] => {
    const doubts = (fields: string[]) => notes.some((note) => note.kind !== 'unread-text' && fields.includes(note.field));
    return [
      { page: traitsPage, kind: 'traits', doubtful: doubts(TRAIT_FIELDS) },
      { page: tablePage ?? traitsPage + 1, kind: 'table', doubtful: doubts(TABLE_FIELDS) },
    ];
  });
}

function itemPages(book: PdfBook, items: Drafted[]): PageAsk[] {
  const flagged = new Set(items.filter((item) => item.status !== 'good').map((item) => item.page));
  const listed = new Set(items.map((item) => item.page));
  return book.pages.filter(holdsItemTable)
    .map(({ number }) => ({ page: number, kind: 'items', doubtful: flagged.has(number) || !listed.has(number) }));
}

function holdsItemTable(page: PdfPage): boolean {
  return tableRows(page).filter((row) => ITEM_ROW.test(squeeze(row))).length >= ITEM_ROWS;
}

export function toReadings(answers: Answer[]): Readings {
  const readings: Readings = { tables: new Map(), traits: new Map(), itemRows: new Map(), lines: new Map() };
  const keep: Record<AskKind, (answer: Answer) => void> = {
    traits: ({ page, text }) => {
      readings.traits.set(page, traitLines(text, page));
      readings.lines.set(page, textLines(text, page));
    },
    table: ({ page, text }) => {
      const table = levelTable(text);
      if (table) {
        readings.tables.set(page, table);
      }
    },
    items: ({ page, text }) => {
      readings.itemRows.set(page, tableRowsOf(text));
    },
    text: ({ page, text }) => {
      readings.lines.set(page, textLines(text, page));
    },
  };
  answers.forEach((answer) => keep[answer.kind](answer));
  return readings;
}
