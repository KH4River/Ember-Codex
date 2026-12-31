import type { Locale } from '../i18n/messages';
import type { ReviewDraft, ReviewEntry, ReviewKind } from '../packs/review';

/** Where reading a rulebook PDF stands. */
export type ReadingState =
  | { status: 'idle' }
  | {
    status: 'running';
    name: string;
    stage: 'opening' | 'scripts' | 'model' | 'suggesting';
    done: number;
    total: number;
    /** Known once the reading model has pages to work through. */
    secondsLeft?: number;
  }
  | ({ status: 'done' } & DraftSummary)
  | { status: 'failed'; name: string; message: string };

/** A draft that waits to be gone over and imported. */
export interface DraftSummary {
  name: string;
  good: number;
  check: number;
  missing: number;
  modelUsed: boolean;
  /** Pages the model was asked about and did not answer. */
  unread: number;
}

/** A rectangle on a page, each side a share of the page, from its top left. */
export interface PageBox { x: number; y: number; width: number; height: number }

/** A rendered page, or where the PDF was when it can no longer be found. */
export type PageImage = { url: string; pages: number } | { missing: string };

/** A box's text, joined as paragraphs for a field and by line for an entry. */
export interface BoxText { paragraphs: string; lines: string }

/** Reads a rulebook in the background. Only the desktop shell has one. */
export interface RulebookApi {
  /** Asks for a PDF and starts reading it, unless one is being read. */
  choose(locale: Locale): Promise<void>;
  /** Stops a reading, or drops the draft. */
  clear(): Promise<void>;
  state(): Promise<ReadingState>;
  /** Returns the way to stop listening. */
  onChange(listener: (state: ReadingState) => void): () => void;
  draft(): Promise<ReviewDraft | null>;
  saveDraft(draft: ReviewDraft): Promise<void>;
  page(page: number): Promise<PageImage>;
  /** Asks where the PDF is now; `other` is a file that is not the same book. */
  findPdf(locale: Locale): Promise<'found' | 'other' | 'cancelled'>;
  readBox(page: number, box: PageBox): Promise<BoxText>;
  readEntry(kind: ReviewKind, page: number, lines: string): Promise<ReviewEntry | null>;
  /** Lets go of the PDF and the model the review screen held. */
  closePages(): Promise<void>;
}
