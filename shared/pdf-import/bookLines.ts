import { assembleLines } from './lines';
import { withSettled, type Settled } from './names';
import { slugLetters, titleCase } from './prose';
import { repairLine, wordCounts } from './repair';
import type { Line, OutlineEntry, PdfPage } from './types';

/** "Chapter 5 | Feats", and not a sentence that names a chapter. */
const RUNNING_HEAD = /^C(hapter|HAPTER) \d+ *($|\||\p{Lu}[^.]*$)/u;

/** The book's lines in order, without running headers, a scan's splits mended
 *  and the lines a second reading settled put right. */
export function bookLines(pages: PdfPage[], settled: Settled[] = []): Line[] {
  return withSettled(mend(pages.flatMap(assembleLines)), settled);
}

export function mend(lines: Line[]): Line[] {
  const words = wordCounts(lines);
  return lines.filter((line) => !RUNNING_HEAD.test(line.text))
    .map((line) => ({ ...line, text: repairLine(line.text, words) }));
}

/** Small capitals come out as capitals, often smaller than the text, with the
 *  odd 1 read as `l`. */
export function isCapitalsHeading({ text }: Line): boolean {
  const lower = text.match(/\p{Ll}/gu)?.length ?? 0;
  return text.length <= 60 && /\p{Lu}{4}/u.test(text.replace(/\s/g, '')) && lower <= 2;
}

/** A heading's name: as the bookmarks spell it, or else in title case. */
export function headingName(line: Line, outline: OutlineEntry[]): string {
  const marked = outline.find((entry) => Math.abs(entry.page - line.page) <= 1
    && slugLetters(entry.title) === slugLetters(line.text));
  if (marked) {
    return marked.title;
  }
  if (line.text === line.text.toUpperCase()) {
    return titleCase(line.text);
  }
  return line.text;
}
