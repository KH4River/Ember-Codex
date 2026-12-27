import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { OutlineEntry, PdfBook, PdfPage, TextRun } from '../shared/pdf-import/types';

type Bookmark = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];
type Progress = (page: number, total: number) => void;

const INVISIBLE_TEXT = 3;
const SCAN_SAMPLES = 5;

export async function readPdfBook(data: Uint8Array, onProgress?: Progress): Promise<PdfBook> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdfjs refuses a Node Buffer, so it gets a plain view of the same bytes.
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const task = getDocument({ data: bytes, verbosity: 0 });
  try {
    const document = await task.promise;
    return {
      pages: await readPages(document, onProgress),
      outline: await readOutline(document, await document.getOutline(), 0),
      scanned: await isScannedBook(document),
    };
  } finally {
    await task.destroy();
  }
}

/** A scan's text layer is written invisibly over the picture of the page. */
export async function isScannedPage(document: PDFDocumentProxy, number: number): Promise<boolean> {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { fnArray, argsArray } = await (await document.getPage(number)).getOperatorList();
  return fnArray.some((operator, i) =>
    operator === OPS.setTextRenderingMode && argsArray[i]?.[0] === INVISIBLE_TEXT);
}

/** Looks at a few pages spread over the book, past a cover that has no text. */
async function isScannedBook(document: PDFDocumentProxy): Promise<boolean> {
  for (let sample = 1; sample <= SCAN_SAMPLES; sample++) {
    const number = Math.ceil(document.numPages * sample / (SCAN_SAMPLES + 1));
    if (await isScannedPage(document, number)) {
      return true;
    }
  }
  return false;
}

async function readPages(document: PDFDocumentProxy, onProgress?: Progress): Promise<PdfPage[]> {
  const pages: PdfPage[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    pages.push(await readPage(document, number));
    onProgress?.(number, document.numPages);
  }
  return pages;
}

export async function readPage(document: PDFDocumentProxy, number: number): Promise<PdfPage> {
  const page = await document.getPage(number);
  const [left = 0, bottom = 0, right = 0, top = 0] = page.view;
  const content = await page.getTextContent();
  const runs: TextRun[] = [];
  for (const item of content.items) {
    if ('str' in item) {
      const [, , , , x, y] = item.transform;
      runs.push({ text: item.str, x, y, width: item.width, height: item.height });
    }
  }
  return { number, width: right - left, height: top - bottom, runs };
}

async function readOutline(
  document: PDFDocumentProxy, bookmarks: Bookmark[] | null, depth: number,
): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  for (const bookmark of bookmarks ?? []) {
    const page = await destinationPage(document, bookmark.dest);
    if (page !== null) {
      entries.push({ title: bookmark.title, page, depth });
    }
    entries.push(...await readOutline(document, bookmark.items, depth + 1));
  }
  return entries;
}

/** The 1-based page a bookmark leads to, if it leads to one. */
async function destinationPage(
  document: PDFDocumentProxy, destination: Bookmark['dest'],
): Promise<number | null> {
  let target = destination;
  if (typeof target === 'string') {
    target = await document.getDestination(target);
  }
  const reference = target?.[0];
  if (!reference) {
    return null;
  }
  return document.getPageIndex(reference).then((index) => index + 1, () => null);
}
