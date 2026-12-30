import { letterDistance, slugLetters } from './prose';
import { grade } from './grade';
import { textLines } from './modelTables';
import { holdsMore, unshared, words } from './sameText';
import type { DraftNote, DraftSpell, Line, NoteKind } from './types';

/** A name this close is the same spell. */
const MISREAD_LETTERS = 2;
/** This many words running that a reading lacks are text it dropped. */
const MISSING_WORDS = 3;
const BULLET = /^[•·-] /;
const RUN_IN_HEADING = / (?=(?:Using a Higher-Level Spell Slot|Cantrip Upgrade)\.)/g;
/** Doubts of where an entry stands in the book, which its own text cannot end. */
const OF_THE_BOOK = new Set<NoteKind>(['duplicate-key', 'cut-short']);

/** Whether the model's reading of an entry is borne out. Each word and number
 *  has to be read again by some other reader, and the second reader of the
 *  picture and the page's own text must not show that any were left out. */
export function isConfirmed(
  read: string, { witnesses, text }: { witnesses: string[]; text: string }, knownWords: Set<string>,
): boolean {
  const said = readWords(read, knownWords);
  const unseen = [...witnesses, text].map((other) => new Set(unshared(said, readWords(other, knownWords))));
  if (said.length === 0 || said.some((_, i) => unseen.every((missed) => missed.has(i)))) {
    return false;
  }
  return !isShort(read, [witnesses[0] ?? '', text], knownWords);
}

/** A reading as lines. The model keeps the printed lines or gives each
 *  paragraph a line of its own, and only the first breaks sentences. */
export function readingLines(text: string, page: number): Line[] {
  // One such break may only be where a column ends.
  const printed = [...text.matchAll(/[\p{Ll},]\n(?=\p{Ll})/gu)].length > 1;
  const lines = text.replace(RUN_IN_HEADING, '\n\n').split(/\n\s*\n/)
    .flatMap((block) => textLines(block, page).map((line, i) => ({ line, first: i === 0 })));
  return lines.map(({ line, first }, i) => ({
    ...line, indent: opensParagraph(line.text, lines[i - 1]?.line.text ?? '', first || !printed),
  }));
}

/** A new block or line opens a paragraph unless it plainly carries a sentence
 *  on, which it may over the end of a column. */
function opensParagraph(text: string, before: string, apart: boolean): boolean {
  return BULLET.test(text) || (apart && !/^\p{Ll}/u.test(text) && !/[\p{Ll},]$/u.test(before));
}

/** Whether both readings hold a word the model's lacks, or either a run of them. */
function isShort(read: string, others: [string, string], knownWords: Set<string>): boolean {
  const said = readWords(read, knownWords);
  const [first, second] = others.map((other) => {
    const found = readWords(other, knownWords);
    return new Set(unshared(found, said).map((i) => found[i]!));
  }) as [Set<string>, Set<string>];
  return [...first].some((word) => second.has(word))
    || others.some((other) => holdsMore(other, read, knownWords, MISSING_WORDS));
}

/** Words with a one or a nought read as the letter they look like put right. */
function readWords(text: string, knownWords: Set<string>): string[] {
  return words(text, knownWords).map((word) => word.replace(/^[il](?=d\d)|^[il]$/, '1').replace(/^o$/, '0'));
}

/** A draft made again from a confirmed reading of the spell's own picture. */
export function confirmedSpell(draft: DraftSpell, rereads: DraftSpell[]): DraftSpell {
  const [reread, ...others] = rereads;
  if (!reread || others.length > 0 || reread.status === 'missing' || !isSameName(draft, reread)) {
    return draft;
  }
  const notes: DraftNote[] = [...draft.notes.filter((note) => OF_THE_BOOK.has(note.kind)), ...reread.notes];
  const spell = { ...reread.spell, key: draft.spell.key };
  return { ...draft, spell, notes, status: grade(notes) };
}

function isSameName(draft: DraftSpell, reread: DraftSpell): boolean {
  return letterDistance(slugLetters(draft.spell.name), slugLetters(reread.spell.name)) <= MISREAD_LETTERS;
}
