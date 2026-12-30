import { describe, expect, it } from 'vitest';

import { assembleLines } from './lines';
import type { PdfPage, TextRun } from './types';

const run = (text: string, x: number, y: number, width = 100, height = 11) =>
  ({ text, x, y, width, height });
const page = (runs: TextRun[]): PdfPage => ({ number: 7, width: 612, height: 792, runs });
const texts = (runs: TextRun[]) => assembleLines(page(runs)).map((line) => line.text);

describe('assembleLines', () => {
  it('keeps a paragraph that runs into the foot margin, and no footer under it', () => {
    expect(texts([run('one', 55, 45), run('two', 55, 31), run('three', 55, 17), run('Chapter 7', 55, 4)]))
      .toEqual(['one', 'two']);
    expect(texts([run('body', 55, 60), run('Some Footer 5', 55, 30)])).toEqual(['body']);
  });

  it('keeps where a line stands, as shares of the page from its top left', () => {
    const [line] = assembleLines(page([run('one', 61.2, 396, 122.4, 7.92)]));
    expect(line!.box!.x).toBeCloseTo(0.1);
    expect(line!.box!.y).toBeCloseTo(0.49);
    expect(line!.box!.width).toBeCloseTo(0.2);
    expect(line!.box!.height).toBeCloseTo(0.01);
  });

  it('joins the runs of one line, spacing only across a gap', () => {
    expect(texts([run('Range:', 55, 372, 30), run('150 feet', 90, 372)])).toEqual(['Range: 150 feet']);
    expect(texts([run('fi', 55, 300, 8), run('re', 63, 300, 10)])).toEqual(['fire']);
  });

  it('reads the left column before the right one', () => {
    expect(texts([run('right top', 320, 700), run('left top', 55, 700), run('left low', 55, 600)]))
      .toEqual(['left top', 'left low', 'right top']);
  });

  it('keeps a single-column line whole', () => {
    const wide = [700, 686, 672].map((y) => run('a line across the page', 55, y, 500));
    expect(texts([...wide, run('start', 55, 600, 40), run('end', 330, 600, 40)]).at(-1))
      .toBe('start end');
  });

  it('gives a line the size of its tallest run', () => {
    const lines = assembleLines(page([run('Big', 55, 700, 30, 18), run('small', 90, 700, 30, 9)]));
    expect(lines.map((line) => line.size)).toEqual([18]);
  });

  it('drops page furniture and marks an indented line', () => {
    const lines = assembleLines(page([
      run('273', 300, 8), run('one', 55, 700), run('two', 55, 686), run('three', 64, 672),
    ]));
    expect(lines.map((l) => [l.text, l.indent, l.page]))
      .toEqual([['one', false, 7], ['two', false, 7], ['three', true, 7]]);
  });
});
