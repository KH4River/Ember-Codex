import { grade } from './grade';
import { letterDistance, slugLetters } from './prose';
import { sameText } from './sameText';
import { team } from './team';
import type { DraftEntry, DraftNote, NoteKind } from './types';
import { unknownShare } from './vocabulary';

/** A name this close to another on the same page is the same entry, misread. */
const MISREAD_LETTERS = 2;
/** The script's own trouble with the page, which says nothing of the entry. */
const OWN_TROUBLE = new Set<NoteKind>(['ocr-corrected', 'misread-name', 'name-differs-from-outline', 'not-found']);

interface Entry { key: string; name: string; description?: string }
export interface TeamRules {
  knownWords: Set<string>;
  /** A scan's letters are guesses, so nothing in it is sure until read twice. */
  scanned: boolean;
}

/** Two readings of one kind of entry. In a scan every entry needs both; any
 *  other book's text is exact, and the model speaks only where the script
 *  doubts. */
export function teamEntries<T>(
  script: DraftEntry<T>[], model: DraftEntry<T>[], rules: TeamRules,
): DraftEntry<T>[] {
  const unmatched = new Set(model);
  const teamed = script.map((own) => {
    const seen = counterpart(own, model);
    if (seen) {
      unmatched.delete(seen);
    }
    if (own.status === 'good' && !rules.scanned) {
      return own;
    }
    if (seen) {
      return teamEntry(own, seen, rules.knownWords);
    }
    if (rules.scanned) {
      return noted(own, { kind: 'read-once', field: 'entry' });
    }
    return own;
  });
  const added = [...unmatched].filter((seen) => seen.status !== 'missing')
    .map((seen) => noted(seen, { kind: 'model-filled', field: 'entry' }));
  return [...teamed, ...added];
}

function noted<T>(entry: DraftEntry<T>, note: DraftNote): DraftEntry<T> {
  const notes = [...entry.notes, note];
  return { ...entry, notes, status: grade(notes) };
}

function counterpart<T>(own: DraftEntry<T>, model: DraftEntry<T>[]): DraftEntry<T> | undefined {
  const name = slugLetters((own.entry as Entry).name);
  return model.find((seen) => seen.entry.key === own.entry.key)
    ?? model.find((seen) => seen.page === own.page
      && letterDistance(slugLetters((seen.entry as Entry).name), name) <= MISREAD_LETTERS);
}

function teamEntry<T>(own: DraftEntry<T>, seen: DraftEntry<T>, knownWords: Set<string>): DraftEntry<T> {
  const model: Entry = { ...seen.entry as Entry };
  const script = agreed({ ...own.entry as Entry }, model, knownWords);
  // Of two texts that differ, the one with fewer unknown words stands.
  const kept: DraftNote[] = [];
  if (script.description && model.description !== script.description
    && unknownShare(model.description ?? '', knownWords) >= unknownShare(script.description, knownWords)) {
    kept.push({ kind: 'readers-differ', field: 'description', detail: JSON.stringify(model.description) });
    delete model.description;
  }
  // A name no check questioned stands: the model misreads letters too.
  if (!own.notes.some((note) => note.field === 'name')) {
    model.key = script.key;
    model.name = script.name;
  }
  const teamed = team(script, model, () => true);
  const open = own.notes.filter((note) => !teamed.settled.includes(note.field));
  // The key only follows the name.
  const notes = [...open, ...kept, ...teamed.notes.filter((note) => note.field !== 'key'), ...onlyScript(script, seen.entry)];
  notes.push(...seen.notes.filter((note) => !OWN_TROUBLE.has(note.kind)
    && !notes.some((one) => one.kind === note.kind && one.field === note.field)));
  return { ...own, entry: teamed.values as DraftEntry<T>['entry'], notes, status: grade(notes) };
}

/** What the script read and the model did not. */
function onlyScript(script: Entry, model: object): DraftNote[] {
  const seen = model as Record<string, unknown>;
  return Object.entries(script).filter(([field, value]) => value !== undefined && seen[field] === undefined)
    .map(([field, value]) => ({ kind: 'readers-differ', field, detail: JSON.stringify(value) }));
}

/** The script's entry with the model's cleaner text where the two say the same. */
function agreed(script: Entry, model: Entry, knownWords: Set<string>): Entry {
  const seen = model as unknown as Record<string, unknown>;
  const fields = Object.entries(script).map(([field, value]) => {
    if (field !== 'key' && field !== 'name' && saysTheSame(value, seen[field], knownWords)) {
      return [field, seen[field]];
    }
    return [field, value];
  });
  return Object.fromEntries(fields) as Entry;
}

function saysTheSame(own: unknown, seen: unknown, knownWords: Set<string>): boolean {
  if (typeof own === 'string' && typeof seen === 'string') {
    return sameText(own, seen, knownWords);
  }
  if (Array.isArray(own) && Array.isArray(seen)) {
    return own.length === seen.length && own.every((one, i) => saysTheSame(one, seen[i], knownWords));
  }
  if (own && seen && typeof own === 'object' && typeof seen === 'object') {
    const other = seen as Record<string, unknown>;
    // A key follows its name, which is compared itself.
    return Object.keys({ ...own, ...seen }).filter((field) => field !== 'key')
      .every((field) => saysTheSame((own as Record<string, unknown>)[field], other[field], knownWords));
  }
  return own === seen;
}
