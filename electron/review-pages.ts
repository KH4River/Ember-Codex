import { existsSync, readFileSync } from 'node:fs';

import type { BoxText, PageBox, PageImage } from '../shared/api/RulebookApi';
import type { ReviewEntry, ReviewKind } from '../shared/packs/review';
import { readBoxed } from '../shared/pdf-import/readBoxed';
import { knownWords } from '../shared/pdf-import/vocabulary';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import type { DraftFile } from './draft-file';
import { openPdfPictures, type PdfPictures } from './pdf-pages';
import { askReadingModel, startReadingModel } from './reading-model';
import type { RunningModel } from './reading-job';

export type ReviewPages = ReturnType<typeof reviewPages>;

/** The draft's PDF as the review screen looks at it. The file and the model
 *  are opened when first needed, and held until the screen is left. */
export function reviewPages(drafts: DraftFile, modelDirectory: string) {
  let open: { path: string; pictures: Promise<PdfPictures> } | null = null;
  let model: Promise<RunningModel | null> | null = null;
  let words: Set<string> | null = null;

  /** Null where the file is no longer there. */
  function pictures(): Promise<PdfPictures> | null {
    const path = drafts.read()?.path;
    if (!path || !existsSync(path)) {
      return null;
    }
    if (open?.path !== path) {
      void open?.pictures.then((held) => held.close());
      open = { path, pictures: openPdfPictures(readFileSync(path)) };
    }
    return open.pictures;
  }

  return {
    async image(page: number): Promise<PageImage> {
      const held = await pictures();
      if (!held) {
        return { missing: drafts.read()?.path ?? '' };
      }
      const png = await held.png(page);
      return { url: `data:image/png;base64,${png.toString('base64')}`, pages: held.pages };
    },
    /** A scan's text layer is poor, so there the model reads the box. */
    async box(page: number, box: PageBox): Promise<BoxText> {
      const held = await pictures();
      if (!held) {
        return { paragraphs: '', lines: '' };
      }
      if (await held.isScan(page)) {
        model ??= startReadingModel(modelDirectory).catch(() => null);
        const running = await model;
        if (running) {
          const text = await askReadingModel(running.url, 'Text Recognition:', await held.png(page, box));
          return { paragraphs: text.trim(), lines: text.trim() };
        }
      }
      return held.text(page, box);
    },
    entry(kind: ReviewKind, page: number, lines: string): ReviewEntry | null {
      words ??= knownWords(SRD_PACK_JSON);
      return readBoxed(kind, lines, page, words);
    },
    /** Whether the file at `path` is the draft's book, by its page count; if
     *  so the draft is pointed at it. */
    async moveTo(path: string): Promise<boolean> {
      const saved = drafts.read();
      if (!saved) {
        return false;
      }
      const picked = await openPdfPictures(readFileSync(path));
      const same = picked.pages === saved.pageCount;
      await picked.close();
      if (same) {
        drafts.write({ ...saved, path });
      }
      return same;
    },
    close(): void {
      void open?.pictures.then((held) => held.close());
      void model?.then((running) => running?.stop());
      open = null;
      model = null;
    },
  };
}
