import { describe, expect, it } from 'vitest';

import { entryBoxes } from './entryBox';
import type { Line } from './types';

const line = (page: number, x: number, y: number, width = 0.35): Line =>
  ({ text: 'a', page, indent: false, size: 10, box: { x, y, width, height: 0.02 } });

describe('entryBoxes', () => {
  it('runs from the name down to the next heading in the same column', () => {
    const [box, ...rest] = entryBoxes([line(3, 0.08, 0.2), line(3, 0.08, 0.24)], line(3, 0.08, 0.5));
    expect(rest).toEqual([]);
    expect(box).toMatchObject({ page: 3, x: 0, width: 0.5 });
    expect(box!.y).toBeCloseTo(0.19);
    expect(box!.y + box!.height).toBeCloseTo(0.495);
  });

  it('gives one box to each column and page it crosses, in reading order', () => {
    const boxes = entryBoxes(
      [line(3, 0.08, 0.8), line(3, 0.55, 0.1), line(4, 0.08, 0.1)], line(4, 0.08, 0.3));
    expect(boxes.map(({ page, x }) => [page, x])).toEqual([[3, 0], [3, 0.5], [4, 0]]);
    expect(boxes[0]!.y + boxes[0]!.height).toBeCloseTo(0.975);
  });

  it('takes more room over a piece that carries on from the one before', () => {
    const [, second] = entryBoxes([line(3, 0.08, 0.8), line(3, 0.55, 0.1)], undefined);
    expect(second!.y).toBeCloseTo(0.08);
  });

  it('runs to the foot of the page where the next heading stands elsewhere', () => {
    const [box] = entryBoxes([line(3, 0.55, 0.2)], line(4, 0.08, 0.1));
    expect(box!.y + box!.height).toBeCloseTo(0.975);
    expect(entryBoxes([line(3, 0.55, 0.2)], undefined)).toHaveLength(1);
  });

  it('takes the whole width for a line that crosses the middle', () => {
    expect(entryBoxes([line(3, 0.08, 0.2, 0.8)], undefined)[0]).toMatchObject({ x: 0, width: 1 });
  });

  it('gives no box when a line has no place on a page', () => {
    expect(entryBoxes([{ text: 'a', page: 1, indent: false, size: 10 }], undefined)).toEqual([]);
  });
});
