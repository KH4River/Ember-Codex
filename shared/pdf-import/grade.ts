import type { DraftNote, EntryStatus } from './types';

export function grade(notes: DraftNote[]): EntryStatus {
  if (notes.some((note) => note.kind === 'not-found')) {
    return 'missing';
  }
  // A repair lands on an accepted form, so it is recorded but leaves no doubt.
  if (notes.some((note) => note.kind !== 'ocr-corrected')) {
    return 'check';
  }
  return 'good';
}
