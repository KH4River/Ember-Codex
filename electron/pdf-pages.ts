import type { BoxText, PageBox } from '../shared/api/RulebookApi';
import { assembleLines } from '../shared/pdf-import/lines';
import { toParagraphs } from '../shared/pdf-import/prose';
import type { TextRun } from '../shared/pdf-import/types';
import { isScannedPage, readPage } from './pdf-book';

/** The pages of a PDF as the reading model and the review screen need them. */

/** Twice the page's own size, which the model reads reliably. */
const SCALE = 2;

export interface PdfPictures {
  pages: number;
  isScan(page: number): Promise<boolean>;
  /** The page, or the part of it inside `box`, `scale` times its own size. */
  png(page: number, box?: PageBox, scale?: number): Promise<Buffer>;
  /** What the text layer holds inside `box`. */
  text(page: number, box: PageBox): Promise<BoxText>;
  close(): Promise<void>;
}

interface CanvasFactory {
  create(width: number, height: number): {
    canvas: { toBuffer(type: 'image/png'): Buffer };
    context: { drawImage(source: unknown, ...measures: number[]): void };
  };
}

export async function openPdfPictures(data: Uint8Array): Promise<PdfPictures> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(data), verbosity: 0 });
  const document = await task.promise;
  return {
    pages: document.numPages,
    async isScan(number) {
      if (number > document.numPages) {
        return false;
      }
      return isScannedPage(document, number);
    },
    async png(number, box, scale = SCALE) {
      const page = await document.getPage(number);
      const viewport = page.getViewport({ scale });
      const factory = document.canvasFactory as CanvasFactory;
      const whole = factory.create(viewport.width, viewport.height);
      await page.render({ canvas: whole.canvas as never, canvasContext: whole.context as never, viewport }).promise;
      if (!box) {
        return whole.canvas.toBuffer('image/png');
      }
      const width = Math.max(1, box.width * viewport.width);
      const height = Math.max(1, box.height * viewport.height);
      const part = factory.create(width, height);
      part.context.drawImage(
        whole.canvas, box.x * viewport.width, box.y * viewport.height, width, height, 0, 0, width, height);
      return part.canvas.toBuffer('image/png');
    },
    async text(number, box) {
      const page = await readPage(document, number);
      const inside = ({ x, y, width, height }: TextRun) => {
        const across = (x + width / 2) / page.width;
        const down = 1 - (y + height / 2) / page.height;
        return across >= box.x && across <= box.x + box.width && down >= box.y && down <= box.y + box.height;
      };
      const lines = assembleLines({ ...page, runs: page.runs.filter(inside) });
      return { paragraphs: toParagraphs(lines, /^•/), lines: lines.map((line) => line.text).join('\n') };
    },
    close: () => task.destroy(),
  };
}
