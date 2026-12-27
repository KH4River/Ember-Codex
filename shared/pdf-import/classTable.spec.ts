import { describe, expect, it } from 'vitest';

import { readClassTable } from './classTable';
import type { PdfPage, TextRun } from './types';

const run = (text: string, x: number, y: number, width = text.length * 5): TextRun =>
  ({ text, x, y, width, height: 9.5 });
const row = (level: number) => {
  const y = 700 - level * 15;
  return [run(`${level}`, 80, y), run('+2', 129, y), run('Spark, Glow', 170, y, 80),
    run(`${level > 2 ? 3 : 2}`, 412, y), run(level > 1 ? '1' : '—', 515, y)];
};
const header = [
  run('Proficiency', 111, 711), run('Ember', 500, 711),
  run('Level', 71, 699), run('Bonus', 121, 699), run('Class Features', 170, 699), run('Flames', 403, 699, 25),
  run('Kindled', 500, 699),
];
const levels = Array.from({ length: 20 }, (_, i) => i + 1);
const page = (runs: TextRun[]): PdfPage => ({ number: 3, width: 612, height: 792, runs });

describe('readClassTable', () => {
  const body = run('Body text above the table.', 63, 760, 200);
  const table = readClassTable(page([body, ...header, ...levels.flatMap(row)]))!;

  it('names each column by its header, joined top to bottom', () => {
    expect(table.columns.map((column) => column.name)).toEqual(['Flames', 'Ember Kindled']);
  });

  it('gives each column a value for each level', () => {
    expect(table.columns[0]!.values.slice(0, 3)).toEqual(['2', '2', '3']);
    expect(table.columns[1]!.values.slice(0, 2)).toEqual(['—', '1']);
  });

  it('reads the features of each level, with a wrapped second line', () => {
    const wrapped = run('Flare', 170, 700 - 15 - 8);
    const read = readClassTable(page([...header, ...levels.flatMap(row), wrapped]))!;
    expect(read.features[0]).toBe('Spark, Glow Flare');
  });

  it('returns the runs it used, and leaves the text around it', () => {
    expect(table.used.has(body)).toBe(false);
    expect(table.used.size).toBe(header.length + 100);
  });

  it('is null on a page without a level table', () => {
    expect(readClassTable(page([body, run('1', 80, 600)]))).toBeNull();
  });
});

describe('readClassTable on a scanned page', () => {
  const run = (text: string, x: number, y: number) => ({ text, x, y, height: 10, width: 10 });
  const written = (level: number) => ({ 1: 'l', 5: 's', 11: 'll' } as Record<number, string>)[level] ?? `${level}`;
  const rows = Array.from({ length: 20 }, (_, i) => {
    const y = 600 - i * 16;
    return [run(written(i + 1), 80, y), run('+2', 120, y - 4), run('Toll', 170, y), run(i === 0 ? 'l' : '3', 400, y + 2)];
  }).flat();
  const table = readClassTable({ number: 1, width: 612, height: 792, runs: rows });

  it('reads the letters a scan puts for digits, in rows that stagger', () => {
    expect(table?.columns[0]?.values.slice(0, 3)).toEqual(['1', '3', '3']);
    expect(table?.used.has(rows[0]!)).toBe(true);
  });
});

describe('readClassTable on a tilted page', () => {
  const run = (text: string, x: number, y: number) => ({ text, x, y, height: 10, width: 10 });
  const rows = Array.from({ length: 20 }, (_, i) => {
    const y = 600 - i * 15;
    // 0.025 of tilt lifts a cell 320 points to the right by half a row and more.
    return [run(`${i + 1}`, 80, y), run('+2', 120, y + 1), run('Toll', 170, y + 2.25),
      run(`${i + 1}`, 440, y + 9), run(`${i + 1}`, 500, y + 10.5)];
  }).flat();

  it('keeps each value in its own row', () => {
    const [first] = readClassTable({ number: 1, width: 612, height: 792, runs: rows })!.columns;
    expect(first!.values.slice(0, 3)).toEqual(['1', '2', '3']);
  });
});
