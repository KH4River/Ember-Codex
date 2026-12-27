import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';

import { readPdfBook } from './pdf-book';

/** A one-page PDF with one line of text and one bookmark. pdfjs rebuilds the
 *  missing cross-reference table. */
function tinyPdf(destination = '[3 0 R /Fit]', rendering = 0): Uint8Array {
  const stream = `BT ${rendering} Tr /F1 11 Tf 55 700 Td (EMBER LANCE) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R /Dests << /lance [3 0 R /Fit] >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>',
    `<< /Title (Ember Lance) /Parent 6 0 R /Dest ${destination} >>`,
  ];
  const body = objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('');
  return new TextEncoder().encode(`%PDF-1.7\n${body}trailer\n<< /Root 1 0 R >>\n%%EOF`);
}

const bookmark = { title: 'Ember Lance', page: 1, depth: 0 };

describe('readPdfBook', () => {
  it('returns the text runs and the outline', async () => {
    const book = await readPdfBook(tinyPdf());
    expect(book.outline).toEqual([bookmark]);
    expect(book.pages[0]).toMatchObject({ number: 1, width: 612, height: 792 });
    expect(book.pages[0]?.runs[0]).toMatchObject({ text: 'EMBER LANCE', x: 55, y: 700, height: 11 });
  });

  it('knows a scan by its invisible text', async () => {
    expect((await readPdfBook(tinyPdf())).scanned).toBe(false);
    expect((await readPdfBook(tinyPdf(undefined, 3))).scanned).toBe(true);
  });

  it('follows a bookmark that names its destination', async () => {
    expect((await readPdfBook(tinyPdf('/lance'))).outline).toEqual([bookmark]);
  });

  it('skips a bookmark that leads to no page', async () => {
    expect((await readPdfBook(tinyPdf('/nowhere'))).outline).toEqual([]);
    expect((await readPdfBook(tinyPdf('[5 0 R /Fit]'))).outline).toEqual([]);
  });

  it('takes the bytes a file read returns, and reports each page', async () => {
    const progress: number[][] = [];
    const book = await readPdfBook(Buffer.from(tinyPdf()), (page, total) => progress.push([page, total]));
    expect(book.pages).toHaveLength(1);
    expect(progress).toEqual([[1, 1]]);
  });

  it('refuses a file that is not a PDF', async () => {
    await expect(readPdfBook(new TextEncoder().encode('not a pdf'))).rejects.toThrow();
  });
});
