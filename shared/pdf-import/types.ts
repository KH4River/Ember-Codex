import type { PackEffect, PackClass, PackSpell } from '../models/ContentPack';
import type { Named } from './names';
import type { Part } from './wordings';

/** PDF coordinates: origin bottom left, so a larger y is higher up. */
export interface TextRun { text: string; x: number; y: number; width: number; height: number }
export interface PdfPage { number: number; width: number; height: number; runs: TextRun[] }
export interface OutlineEntry { title: string; page: number; depth: number }
/** A scanned book's text was guessed from its pictures, so it may be misread. */
export interface PdfBook { pages: PdfPage[]; outline: OutlineEntry[]; scanned?: boolean }
/** A place on a page, as shares of it from the top left. */
export interface Box { x: number; y: number; width: number; height: number }
export type EntryBox = Box & { page: number };
export interface Line { text: string; page: number; indent: boolean; size: number; box?: Box }

export type NoteKind =
  | 'not-found' | 'unexpected-value' | 'ocr-corrected' | 'name-differs-from-outline'
  | 'unread-text' | 'older-layout' | 'may-hold-another-entry' | 'unmapped-mechanic'
  | 'unknown-class' | 'cut-short' | 'duplicate-key' | 'unknown-words' | 'misread-name'
  | 'table-feature-missing' | 'model-filled' | 'readers-differ' | 'read-once'
  | 'feature-differs';
/** `page` is where a second reading could settle the doubt. */
export interface DraftNote { kind: NoteKind; field: string; detail?: string; page?: number; sentence?: string; box?: Box; proposal?: Part }

export type EntryStatus = 'good' | 'check' | 'missing';
export interface DraftSpell {
  spell: Partial<PackSpell> & { key: string; name: string };
  page: number;
  status: EntryStatus;
  notes: DraftNote[];
  /** Where it stands, for reading it again on its own, and what the page's
   *  text holds there. */
  boxes?: EntryBox[];
  text?: string;
}
/** One entry's own picture, read by the model and, more than once, by a second
 *  reader. */
export interface Reread { read: string; witnesses: string[] }
export interface SpellDraft { spells: DraftSpell[]; missed: OutlineEntry[] }

export interface DraftClass {
  class: Partial<PackClass> & { key: string; name: string };
  /** The level table's own columns, such as a count of uses per level. */
  columns: { name: string; values: string[] }[];
  /** The text of the core traits table, for a reader that fills what was missed. */
  traitsText: string;
  page: number;
  /** Where its traits table and its level table stand, the latter if found. */
  traitsPage: number;
  tablePage?: number;
  /** The names inside it: its features, its subclasses and theirs. */
  named: Named[];
  status: EntryStatus;
  notes: DraftNote[];
}
export interface ClassDraft { classes: DraftClass[] }

/** One drafted entry of any kind that needs no table of its own. */
export interface DraftEntry<T> {
  entry: Partial<T> & { key: string; name: string };
  page: number;
  status: EntryStatus;
  notes: DraftNote[];
  /** Effects the entry's actions open, which the pack lists on their own. */
  effects?: PackEffect[];
}
