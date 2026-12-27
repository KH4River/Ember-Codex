import type { Line, PdfPage, TextRun } from './types';

/** Page numbers and running heads sit in this share of the page, top and bottom. */
const MARGIN = 0.04;
/** A page with fewer runs than this share across its middle has two columns. */
const CROSSING_SHARE = 0.1;
const INDENT = 6;

export function assembleLines(page: PdfPage): Line[] {
  const runs = page.runs.filter((run) => isBodyText(run, page.height));
  return splitColumns(runs, page.width / 2).flatMap((column) => columnLines(column, page.number));
}

function isBodyText(run: TextRun, pageHeight: number): boolean {
  return run.text.trim() !== ''
    && run.y >= pageHeight * MARGIN
    && run.y <= pageHeight * (1 - MARGIN);
}

function splitColumns(runs: TextRun[], middle: number): TextRun[][] {
  const crossing = runs.filter((run) => run.x < middle && run.x + run.width > middle);
  if (crossing.length >= runs.length * CROSSING_SHARE) {
    return [runs];
  }
  return [runs.filter((run) => run.x < middle), runs.filter((run) => run.x >= middle)];
}

function columnLines(runs: TextRun[], page: number): Line[] {
  const rows = groupRows(runs);
  const margin = mostCommonStart(rows);
  return rows.map((row) => ({
    text: rowText(row),
    page,
    indent: rowStart(row) - margin >= INDENT,
    size: Math.max(...row.map((run) => run.height)),
  }));
}

/** Top to bottom, each row left to right. */
function groupRows(runs: TextRun[]): TextRun[][] {
  const rows: TextRun[][] = [];
  let baseline = Infinity;
  for (const run of [...runs].sort((a, b) => b.y - a.y)) {
    if (baseline - run.y <= run.height / 2) {
      rows.at(-1)?.push(run);
    } else {
      rows.push([run]);
      baseline = run.y;
    }
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

function rowStart(row: TextRun[]): number {
  return Math.round(row[0]?.x ?? 0);
}

function mostCommonStart(rows: TextRun[][]): number {
  const counts = new Map<number, number>();
  for (const start of rows.map(rowStart)) {
    counts.set(start, (counts.get(start) ?? 0) + 1);
  }
  const [common] = [...counts].sort((a, b) => b[1] - a[1]);
  return common?.[0] ?? 0;
}

function rowText(row: TextRun[]): string {
  let text = '';
  let end = Infinity;
  for (const run of row) {
    if (run.x - end > run.height * 0.2) {
      text += ' ';
    }
    text += run.text;
    end = run.x + run.width;
  }
  return text;
}
