import type { PackSpell } from '../models/ContentPack';

/** PDF coordinates: origin bottom left, so a larger y is higher up. */
export interface TextRun { text: string; x: number; y: number; width: number; height: number }
export interface PdfPage { number: number; width: number; height: number; runs: TextRun[] }
export interface OutlineEntry { title: string; page: number; depth: number }
export interface PdfBook { pages: PdfPage[]; outline: OutlineEntry[] }
export interface Line { text: string; page: number; indent: boolean }

export type NoteKind =
  | 'not-found' | 'unexpected-value' | 'ocr-corrected' | 'name-differs-from-outline'
  | 'unread-text' | 'older-layout' | 'may-hold-another-entry' | 'unmapped-mechanic'
  | 'unknown-class' | 'cut-short' | 'duplicate-key' | 'unknown-words';
export interface DraftNote { kind: NoteKind; field: string; detail?: string }

export type EntryStatus = 'good' | 'check' | 'missing';
export interface DraftSpell {
  spell: Partial<PackSpell> & { key: string; name: string };
  page: number;
  status: EntryStatus;
  notes: DraftNote[];
}
export interface SpellDraft { spells: DraftSpell[]; missed: OutlineEntry[] }
