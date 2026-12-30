import type { Box, Line, PdfPage, TextRun } from './types';

/** Page numbers and running heads sit in this share of the page, top and bottom. */
const MARGIN = 0.04;
/** Below this stand only page numbers. Between it and the margin, a line that
 *  carries on the text above it is part of that text. */
const FOOT = 0.025;
/** A line carries on the one this many of its heights above it. */
const PITCH = 1.6;
/** A page with fewer runs than this share across its middle has two columns. */
const CROSSING_SHARE = 0.1;
const INDENT = 6;

export function assembleLines(page: PdfPage): Line[] {
  const runs = bodyText(page);
  return splitColumns(runs, page.width / 2).flatMap((column) => columnLines(column, page));
}

function bodyText({ runs, height }: PdfPage): TextRun[] {
  const text = runs.filter((run) => run.text.trim() !== '' && run.y <= height * (1 - MARGIN));
  const body = text.filter((run) => run.y >= height * MARGIN);
  const low = text.filter((run) => run.y < height * MARGIN && run.y >= height * FOOT);
  for (const run of low.sort((a, b) => b.y - a.y)) {
    if (body.some((above) => carriesOn(run, above))) {
      body.push(run);
    }
  }
  return body;
}

function carriesOn(run: TextRun, above: TextRun): boolean {
  const gap = above.y - run.y;
  return gap >= 0 && gap <= run.height * PITCH
    && run.x < above.x + above.width && above.x < run.x + run.width;
}

function splitColumns(runs: TextRun[], middle: number): TextRun[][] {
  const crossing = runs.filter((run) => run.x < middle && run.x + run.width > middle);
  if (crossing.length >= runs.length * CROSSING_SHARE) {
    return [runs];
  }
  return [runs.filter((run) => run.x < middle), runs.filter((run) => run.x >= middle)];
}

function columnLines(runs: TextRun[], page: PdfPage): Line[] {
  const rows = groupRows(runs);
  const margin = mostCommonStart(rows);
  return rows.map((row) => ({
    text: rowText(row),
    page: page.number,
    indent: rowStart(row) - margin >= INDENT,
    size: Math.max(...row.map((run) => run.height)),
    box: rowBox(row, page),
  }));
}

function rowBox(row: TextRun[], page: PdfPage): Box {
  const left = row[0]!.x;
  const right = Math.max(...row.map((run) => run.x + run.width));
  const top = Math.max(...row.map((run) => run.y + run.height));
  const foot = Math.min(...row.map((run) => run.y));
  return {
    x: left / page.width,
    y: 1 - top / page.height,
    width: (right - left) / page.width,
    height: (top - foot) / page.height,
  };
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
