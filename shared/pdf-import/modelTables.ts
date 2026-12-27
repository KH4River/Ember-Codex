import type { ClassTable } from './classTable';
import { squeeze } from './prose';
import type { Line } from './types';

/** What the reading model writes for a page, as the parsers take it. */

const LEVELS = 20;
const TEXT_SIZE = 10;
const HEADING_SIZE = 14;
/** Header cells that name no value column. */
const NOT_A_VALUE = /^(level|proficiency(bonus)?|bonus|classfeatures)?$/;

interface Cell { text: string; columns: number; rows: number }

export function levelTable(html: string): ClassTable | null {
  const rows = cellRows(html);
  const body = rows.filter((row) => /^\+\d$/.test(row[1]?.text ?? ''));
  if (body.length !== LEVELS) {
    return null;
  }
  const names = leafCells(rows.slice(0, rows.indexOf(body[0]!)))
    .filter((name) => !NOT_A_VALUE.test(squeeze(name)));
  // Counted from the left: a row may end in a blank cell of no column.
  const columns = names.map((name, index) => ({ name, values: body.map((row) => row[3 + index]?.text ?? '') }));
  return { columns, features: body.map((row) => row[2]?.text ?? ''), used: new Set() };
}

export function tableRowsOf(html: string): string[] {
  return cellRows(html).map((row) => row.map((cell) => cell.text).filter(Boolean).join(' '));
}

/** The traits table is the block of lines that holds the hit die. */
export function traitLines(text: string, page: number): Line[] {
  const block = text.split(/\n\s*\n/).find((part) => squeeze(part).includes('hitpointdie')) ?? '';
  return block.split('\n').filter((line) => line.trim() !== '')
    .map((line) => ({ text: line.trim(), page, indent: false, size: 0 }));
}

/** A page of running text as the model writes it: a line to a paragraph, a
 *  heading in capitals, and a table's row on a line of its own. */
export function textLines(text: string, page: number): Line[] {
  return withPlainRows(text).split('\n').map(plain).filter(Boolean).map((line) => {
    const heading = line.length <= 60 && /\p{Lu}/u.test(line) && line === line.toUpperCase();
    let size = TEXT_SIZE;
    if (heading) {
      size = HEADING_SIZE;
    }
    return { text: line, page, indent: true, size };
  });
}

/** The model sets a table in cells, in bars or in spaces, as it sees fit. */
function withPlainRows(text: string): string {
  return text.replace(/<table.*?<\/table>/gs, (table) => `\n${tableRowsOf(table).join('\n')}\n`)
    .replace(/^ *\|[ :|-]+\| *$/gm, '')
    .replace(/^ *\|(.*)\| *$/gm, (_, row: string) => row.split('|').map((cell) => cell.trim()).filter(Boolean).join(' '));
}

function plain(line: string): string {
  return line.replace(/\*/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
    .replace(/^[#\s]+|\s+$/g, '');
}

export function isHeadingSize(line: Line): boolean {
  return line.size === HEADING_SIZE;
}

export function inPageOrder(pages: Map<number, Line[]>): Line[] {
  return [...pages].sort(([a], [b]) => a - b).flatMap(([, lines]) => lines);
}

function cellRows(html: string): Cell[][] {
  return [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map(([, row]) =>
    [...row!.matchAll(/<t[hd]([^>]*)>(.*?)<\/t[hd]>/gs)].map(([, attributes, inner]) => ({
      text: inner!.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(),
      columns: span(attributes!, 'colspan'),
      rows: span(attributes!, 'rowspan'),
    })));
}

function span(attributes: string, name: string): number {
  return Number(new RegExp(`${name}="(\\d+)"`).exec(attributes)?.[1] ?? 1);
}

/** The header names in column order, a group heading replaced by those under it. */
function leafCells([top = [], ...under]: Cell[][]): string[] {
  const below = [...(under[0] ?? [])];
  const names = top.flatMap((cell) => {
    if (cell.columns > 1 && cell.rows === 1) {
      return below.splice(0, cell.columns).map((leaf) => leaf.text);
    }
    return [cell.text];
  });
  // The model may count a group a column short, which leaves its last one.
  return [...names, ...below.map((leaf) => leaf.text)];
}
