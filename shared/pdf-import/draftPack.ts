import type { PackBackground, PackClass, PackFile, PackSource } from '../models/ContentPack';
import { packFile, REVIEW_KINDS, reviewCounts, type ReviewEntry, type ReviewKind } from '../packs/review';
import { draftAll, type Drafted, type PackVocabulary } from './draftAll';
import type { ItemName } from './equipment';
import { NO_READINGS, type Readings } from './readings';
import { slug } from './prose';
import type { OutlineEntry, PdfBook } from './types';

export interface DraftedPack {
  /** Everything read, for the player to go over. */
  entries: ReviewEntry[];
  file: PackFile;
  /** Entries found but too incomplete to put in the file, as `kind: name`. */
  left: string[];
  /** How many of the file's entries need no look, and how many do. */
  good: number;
  check: number;
}

/** Everything the readers find in a book, as one pack to import. */
export function draftPack(
  book: PdfBook, vocabulary: PackVocabulary, source: PackSource, readings: Readings = NO_READINGS,
): DraftedPack {
  const { found, missed } = draftAll(book, vocabulary, readings);
  // A class can be imported once it has its hit die; the rest can be edited in.
  found.classes = found.classes.map(importableClass);
  resolveOriginFeats(found.backgrounds, found.feats, vocabulary.feats);
  const entries = reviewEntries(found, missed);
  const left = entries.filter((one) => one.status === 'missing').map((one) => `${one.kind}: ${one.entry.name}`);
  const { good, check } = reviewCounts(entries);
  return { entries, file: packFile(source, entries), left, good, check };
}

/** What was drafted, and the spells the bookmarks name that nothing read. */
function reviewEntries(found: Record<ReviewKind, Drafted[]>, missed: OutlineEntry[]): ReviewEntry[] {
  const drafted = REVIEW_KINDS.flatMap((kind) => found[kind].map(({ entry, status, notes, page, effects, spells }, i): ReviewEntry =>
    ({ id: `${kind}:${i}`, kind, entry: { ...entry }, page, status, notes, ...(effects && { effects }), ...(spells && { spells }) })));
  const unread = missed.map(({ title, page }, i): ReviewEntry => ({
    id: `spells:missed:${i}`, kind: 'spells', entry: { key: slug(title), name: title }, page,
    status: 'missing', notes: [{ kind: 'not-found', field: 'entry' }],
  }));
  return [...drafted, ...unread];
}

function importableClass(drafted: Drafted): Drafted {
  if (drafted.status === 'missing' && (drafted.entry as Partial<PackClass>).hitDie) {
    return { ...drafted, status: 'check' };
  }
  return drafted;
}

/** A background names its feat by the SRD's key. A feat of the book's own is
 *  named by its bare key, and one found in neither is left off. */
function resolveOriginFeats(backgrounds: Drafted[], feats: Drafted[], srd: ItemName[]): void {
  const letters = (key: string) => key.replace(/^.*\//, '').replace(/[^\p{L}]/gu, '');
  for (const { entry } of backgrounds) {
    const background = entry as PackBackground;
    background.originFeats = (background.originFeats ?? []).flatMap((named) => {
      const known = srd.find((feat) => letters(feat.key) === letters(named));
      if (known) {
        return [`srd-5.2.1/${known.key}`];
      }
      const own = feats.find(({ entry: feat }) => letters(feat.key) === letters(named));
      if (own) {
        return [own.entry.key];
      }
      return [];
    });
  }
}
