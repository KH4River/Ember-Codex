import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import type { DraftSummary } from '../shared/api/RulebookApi';
import { reviewCounts, type ReviewDraft } from '../shared/packs/review';

/** A draft as it is kept: with its PDF, which is not copied. */
export interface SavedDraft {
  draft: ReviewDraft;
  path: string;
  pageCount: number;
  modelUsed: boolean;
  unread: number;
}

export interface DraftFile {
  read(): SavedDraft | null;
  write(saved: SavedDraft): void;
  remove(): void;
}

export function draftFile(file: string): DraftFile {
  return {
    read() {
      if (!existsSync(file)) {
        return null;
      }
      return JSON.parse(readFileSync(file, 'utf-8')) as SavedDraft;
    },
    write(saved) {
      // Written aside and moved, so a quit cannot leave half a draft.
      writeFileSync(`${file}.tmp`, JSON.stringify(saved));
      renameSync(`${file}.tmp`, file);
    },
    remove() {
      rmSync(file, { force: true });
    },
  };
}

export function summaryOf({ draft, modelUsed, unread }: SavedDraft): DraftSummary {
  return { name: draft.name, ...reviewCounts(draft.entries), modelUsed, unread };
}
