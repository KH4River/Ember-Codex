import { letterDistance, slugLetters } from './prose';
import { wordCounts } from './repair';
import { isHeadingSize } from './modelTables';
import type { DraftNote, Line, PdfBook } from './types';
import { wordsOf } from './vocabulary';

/** A line the first reading garbled, and the second reading of it. */
export interface Settled { page: number; was: string; now: string }
export interface NameCheck { words: Set<string>; settled: Settled[] }
/** `page` is given where a second reading of that page could settle the name. */
export interface Named { name: string; field: string; page?: number }

/** A word a book uses this often is one it means. */
const OFTEN = 3;
/** Pieces of a split word are short, and turn up often in a scan. */
const SHORTEST = 3;
/** A digit or a mark inside a word, or a capital after a small letter. */
const BROKEN = /\d\p{L}|\p{L}\d|[!;~_?*]|\p{Ll}\p{Lu}/u;
/** Longer lines are running text, not a name. */
const LONGEST_NAME = 60;

/** The words a name may use: known content's, the bookmarks', and those the
 *  book itself keeps using, such as the names of its own people and places. A
 *  book that is no scan has its letters right, so all its words count. */
export function nameWords(book: PdfBook, lines: Line[], knownWords: Set<string>): Set<string> {
  if (!book.scanned) {
    return new Set([...knownWords, ...wordCounts(lines).keys()]);
  }
  const marked = book.outline.flatMap((entry) => wordsOf(entry.title));
  const often = [...wordCounts(lines)].filter(([, count]) => count >= OFTEN).map(([word]) => word);
  const own = [...marked, ...often].filter((word) => word.length >= SHORTEST && !runsTogether(word, knownWords));
  return new Set([...knownWords, ...own]);
}

/** "ofthe": a scan drops the space after a small word. */
function runsTogether(word: string, knownWords: Set<string>): boolean {
  return word.startsWith('of') && knownWords.has(word.slice(2));
}

export function looksMisread(name: string, words: Set<string>): boolean {
  return BROKEN.test(name) || wordsOf(name).some((word) => !words.has(word));
}

/** The second reading of each line that looks misread, where it has one. A
 *  scan may hide that a line is a heading, so either reading can say so. */
export function settleLines(
  lines: Line[], words: Set<string>, seen: Map<number, Line[]>, isHeading: (line: Line) => boolean,
): Settled[] {
  return lines.flatMap((line) => {
    const { text, page } = line;
    if (!seen.has(page) || text.length > LONGEST_NAME || !looksMisread(text, words)) {
      return [];
    }
    const others = seen.get(page)!.filter((other) =>
      (isHeading(line) || isHeading(other)) && sameNumbers(text, other.text));
    const now = nearest(text, others.map((other) => other.text));
    if (now === undefined) {
      return [];
    }
    return [{ page, was: text, now }];
  });
}

/** A level, price or weight the first reading made out is not up for change. */
function sameNumbers(first: string, second: string): boolean {
  const numbers = (text: string) => (text.match(/\b\d+\b/g) ?? []).join();
  return numbers(first) === '' || numbers(first) === numbers(second);
}

/** The text closest to `name` by its letters, at most a quarter of them off. */
function nearest(name: string, texts: string[]): string | undefined {
  const letters = slugLetters(name);
  const [best] = texts.map((text) => ({ text, off: letterDistance(letters, slugLetters(text)) }))
    .sort((a, b) => a.off - b.off);
  if (best && best.off <= letters.length / 4) {
    return best.text;
  }
  return undefined;
}

/** Stands for the size of a heading only the model saw. */
const UNMATCHED = -1;

/** The model's lines, each heading as large as the script saw it: the model
 *  tells a heading from text, but not a section's from an entry's. */
export function inScriptSizes(seen: Line[], script: Line[], text: number): Line[] {
  const sizes = new Map<number, number>();
  const sized = seen.map((line) => {
    if (!isHeadingSize(line)) {
      return { ...line, size: text };
    }
    const there = script.filter((own) => own.page === line.page && own.text.length <= LONGEST_NAME);
    const match = nearest(line.text, there.map((own) => own.text));
    const own = there.find((one) => one.text === match);
    if (own) {
      sizes.set(line.page, Math.min(own.size, sizes.get(line.page) ?? Infinity));
    }
    return { ...line, size: own?.size ?? UNMATCHED };
  });
  // One the script lost is as small as the page's smallest, an entry's name.
  return sized.map((line) => {
    if (line.size !== UNMATCHED) {
      return line;
    }
    return { ...line, size: sizes.get(line.page) ?? text + 1 };
  });
}

export function withSettled(lines: Line[], settled: Settled[]): Line[] {
  if (settled.length === 0) {
    return lines;
  }
  const readings = new Map(settled.map(({ page, was, now }) => [`${page}:${slugLetters(was)}`, now]));
  return lines.map((line) => ({ ...line, text: readings.get(`${line.page}:${slugLetters(line.text)}`) ?? line.text }));
}

/** What to tell the player about a name. */
export function nameNotes({ name, field, page }: Named, { words, settled }: NameCheck): DraftNote[] {
  const second = settled.find((one) => (page === undefined || one.page === page)
    && slugLetters(bareName(one.now)) === slugLetters(name));
  if (second) {
    return settledNotes(field, second);
  }
  if (looksMisread(name, words)) {
    return [{ kind: 'misread-name', field, detail: name, ...(page !== undefined && { page }) }];
  }
  return [];
}

/** Two readings of the same letters agree. A name inside an entry is always
 *  shown with its entry, so there a change is only recorded. */
function settledNotes(field: string, { was, now }: Settled): DraftNote[] {
  if (slugLetters(was) === slugLetters(now)) {
    return [];
  }
  if (field === 'name') {
    return [{ kind: 'readers-differ', field, detail: JSON.stringify(bareName(was)) }];
  }
  return [{ kind: 'ocr-corrected', field, detail: bareName(was) }];
}

/** A line's name, without the level before it, the price or weight after, or
 *  the last word of a species' heading. */
function bareName(text: string): string {
  return text.replace(/^level\s*\d+\s*:\s*/i, '').replace(/ (\(|\d|—).*$/, '').replace(/ traits$/i, '').trim();
}
