import type { ReviewEntry, ReviewKind } from '../packs/review';
import { draftFeats } from './draftFeats';
import { draftSpells } from './draftSpells';
import { textLines } from './modelTables';
import { slug, titleCase } from './prose';
import { grade } from './grade';
import { withRules } from './entryMechanics';
import type { PdfBook } from './types';

/** One entry from the text of a box drawn on a page. Spells and feats are read
 *  as the reader reads them; any other kind is its name and its text. */
export function readBoxed(
  kind: ReviewKind, text: string, page: number, knownWords: Set<string>,
): ReviewEntry | null {
  const lines = textLines(text, page);
  const [first, ...rest] = lines;
  if (!first) {
    return null;
  }
  const id = `${kind}:box:${page}:${slug(first.text)}`;
  const book: PdfBook = { pages: [], outline: [] };
  const seen = new Map([[page, lines]]);
  if (kind === 'spells') {
    const [read] = draftSpells(book, knownWords, seen).spells;
    if (read) {
      const { spell, ...found } = read;
      // Boxed by the player, it stands on the reader's own doubts alone.
      const notes = found.notes.filter((note) => note.field !== 'entry');
      return { id, kind, ...found, notes, status: grade(notes), entry: spell };
    }
  }
  if (kind === 'feats') {
    const [read] = draftFeats(book, knownWords, seen);
    if (read) {
      const notes = read.notes.filter((note) => note.field !== 'entry');
      return withRules(kind, { id, kind, page, notes, status: grade(notes), entry: { ...read.entry } }, []);
    }
  }
  let name = first.text;
  if (name === name.toUpperCase()) {
    name = titleCase(name);
  }
  return {
    id, kind, page, status: 'check',
    notes: [{ kind: 'unread-text', field: 'entry' }],
    entry: { key: slug(name), name, description: rest.map((line) => line.text).join('\n\n') },
  };
}
