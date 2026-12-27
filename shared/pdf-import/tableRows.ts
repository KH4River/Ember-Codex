import type { PdfPage } from './types';

/** Runs this close in height share a row. */
const ROW_GAP = 3;

/** A page's rows across its whole width, for a table that spans both columns. */
export function tableRows(page: PdfPage): string[] {
  const runs = page.runs.filter((run) => run.text.trim()).sort((a, b) => b.y - a.y);
  const rows: (typeof runs)[] = [];
  for (const run of runs) {
    const row = rows.at(-1);
    if (row && row[0]!.y - run.y < ROW_GAP) {
      row.push(run);
    } else {
      rows.push([run]);
    }
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x).map((run) => run.text.trim()).join(' '));
}
