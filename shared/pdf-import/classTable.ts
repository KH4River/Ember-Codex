import type { PdfPage, TextRun } from './types';

export interface TableColumn { name: string; values: string[] }
export interface ClassTable {
  /** The columns after level, bonus and features, one value per level. */
  columns: TableColumn[];
  /** The features column, one text per level. */
  features: string[];
  used: Set<TextRun>;
}

const LEVELS = 20;
/** Cells this close in height share a row, a scan staggering them a little. */
const SAME_ROW = 7;
/** The level's digit stands within this distance left of its bonus. */
const LEVEL_REACH = 60;
/** Cells whose middles are this close share a column. */
const SAME_COLUMN = 8;
/** The header sits within this height above the first level. */
const HEADER_HEIGHT = 36;
/** No value column starts this close to the start of the features. */
const FEATURE_WIDTH = 40;
/** A wrapped row continues within this height of the one above. */
const WRAP_HEIGHT = 14;

export function readClassTable(page: PdfPage): ClassTable | null {
  const sources = new Map<TextRun, TextRun>();
  const written = page.runs.filter((run) => run.text.trim() !== '').map((run) => {
    const read = { ...run, text: asNumber(run.text) };
    sources.set(read, run);
    return read;
  });
  const runs = straightened(written, sources);
  const rows = levelRows(runs);
  if (rows.length === 0) {
    return null;
  }
  const used = new Set(rows.flatMap((row) => [...row.before, row.bonus, ...row.after]));
  const features = rows.map((row, index) => featureText(runs, row, rows[index + 1], used));
  const columns = valueColumns(rows);
  const header = headerRuns(runs, rows[0]!.bonus);
  header.forEach((run) => used.add(run));
  return {
    columns: columns.map((column) => named(column, header)),
    features,
    used: new Set([...used].map((run) => sources.get(run)!)),
  };
}

/** A scan reads 1 as `l` or `I` and 5 as `s`, in cells that only hold numbers. */
function asNumber(text: string): string {
  const cell = text.trim();
  if (!/^\+?[\dlIOsS]{1,2}$/.test(cell) || !/[\dlI]|\+/.test(cell) && cell.length > 1) {
    return text;
  }
  return cell.replace(/[lI]/g, '1').replace(/O/g, '0').replace(/[sS]/g, '5');
}

interface Row { bonus: TextRun; before: TextRun[]; after: TextRun[] }

const STEEPEST = 0.03;
const SLOPE_STEP = 0.001;
/** A cell this close to a row's line sits on it. */
const ON_ROW = 3;

/** A scanned page is often tilted, so a row's far cells drift into the next
 *  row. The slope that puts the most numbers on a row is taken out. */
function straightened(runs: TextRun[], sources: Map<TextRun, TextRun>): TextRun[] {
  const rows = levelRows(runs);
  if (rows.length === 0) {
    return runs;
  }
  const origin = rows[0]!.bonus.x;
  const cells = runs.filter((run) => run.x > origin && isValue(run));
  const onRows = (slope: number) => cells.filter((cell) =>
    rows.some((row) => Math.abs(cell.y - slope * (cell.x - origin) - row.bonus.y) <= ON_ROW)).length;
  let best = 0;
  for (let slope = -STEEPEST; slope <= STEEPEST; slope += SLOPE_STEP) {
    if (onRows(slope) > onRows(best)) {
      best = slope;
    }
  }
  return runs.map((run) => {
    const level = { ...run, y: run.y - best * (run.x - origin) };
    sources.set(level, sources.get(run)!);
    return level;
  });
}

/** A level table is the one with a column of 20 proficiency bonuses, which a
 *  scan keeps even where it loses the digit of a level. */
function levelRows(runs: TextRun[]): Row[] {
  const bonuses = runs.filter((run) => /^\+\d$/.test(run.text.trim())).sort((a, b) => a.x - b.x);
  for (const first of bonuses) {
    const column = bonuses.filter((run) => Math.abs(run.x - first.x) <= SAME_COLUMN).sort((a, b) => b.y - a.y);
    if (column.length === LEVELS && column[0]!.text.trim() === '+2') {
      return column.map((bonus) => rowOf(runs, bonus));
    }
  }
  return [];
}

/** The level stands before the bonus; features and values after it. */
function rowOf(runs: TextRun[], bonus: TextRun): Row {
  const level = runs.filter((run) => Math.abs(run.y - bonus.y) < SAME_ROW
    && run.x < bonus.x && run.x >= bonus.x - LEVEL_REACH && /^\d{1,2}$/.test(run.text.trim()));
  const after = runs.filter((run) => Math.abs(run.y - bonus.y) < SAME_ROW && run.x > bonus.x)
    .sort((a, b) => a.x - b.x);
  return { bonus, before: level, after };
}

/** Everything right of the bonus that is not a value: the row's features. */
function featureText(runs: TextRun[], row: Row, next: Row | undefined, used: Set<TextRun>): string {
  const { bonus, after } = row;
  const floor = next?.bonus.y ?? bonus.y - 2 * WRAP_HEIGHT;
  const start = after[0]?.x ?? bonus.x + bonus.width;
  const wrapped = runs.filter((run) =>
    run.y < bonus.y - 2 && run.y > floor + 2 && bonus.y - run.y <= WRAP_HEIGHT && Math.abs(run.x - start) < 3);
  wrapped.forEach((run) => used.add(run));
  const first = after.filter((run) => !isValue(run));
  return [...first, ...wrapped].map((run) => run.text.trim()).join(' ');
}

function isValue(run: TextRun): boolean {
  return /^([+-]?\d+|—|-|\d*d\d+|\+?\d+ ?ft\.?)$/i.test(run.text.trim());
}

interface Column { middle: number; values: string[] }

function middle(run: TextRun): number {
  return run.x + run.width / 2;
}

function valueColumns(rows: Row[]): Column[] {
  const columns: Column[] = [];
  const featureStart = rows[0]?.after[0]?.x ?? 0;
  rows.forEach((row, level) => {
    for (const run of row.after.filter((cell) => cell.x > featureStart + FEATURE_WIDTH && isValue(cell))) {
      let column = columns.find((other) => Math.abs(other.middle - middle(run)) <= SAME_COLUMN);
      if (!column) {
        column = { middle: middle(run), values: Array<string>(LEVELS).fill('') };
        columns.push(column);
      }
      column.values[level] = run.text.trim();
    }
  });
  return columns.sort((a, b) => a.middle - b.middle);
}

function headerRuns(runs: TextRun[], first: TextRun): TextRun[] {
  const base = first.y;
  return runs.filter((run) => run.y > base + SAME_ROW && run.y <= base + HEADER_HEIGHT && run.x >= first.x - LEVEL_REACH);
}

/** A header word belongs to a column when the column's middle is under it. A
 *  group label over several columns starts with a dash and names none. */
function named(column: Column, header: TextRun[]): TableColumn {
  const words = header
    .filter((run) => !run.text.startsWith('—'))
    .filter((run) => Math.abs(middle(run) - column.middle) <= Math.max(SAME_COLUMN, run.width / 2))
    .sort((a, b) => b.y - a.y);
  return { name: words.map((run) => run.text.trim()).join(' '), values: column.values };
}
