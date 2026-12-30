import { describe, expect, it } from 'vitest';

import { placeNotes } from './placeNotes';
import type { DraftNote, Line } from './types';

const line = (text: string, y: number, x = 0.1, page = 3): Line =>
  ({ text, page, indent: false, size: 10, box: { x, y, width: 0.3, height: 0.01 } });
const lines = [
  line('EMBERFOLK', 0.1), line('Glow. You shed bright', 0.2), line('light.', 0.22),
  line('ASHFOLK', 0.5), line('Glow. You shed bright light.', 0.6),
];
const placed = (sentence: string, name = 'Emberfolk') => {
  const note: DraftNote = { kind: 'unmapped-mechanic', field: 'features', sentence };
  return placeNotes({ entry: { key: 'a', name }, page: 3, status: 'check', notes: [note] }, lines).notes[0]!;
};

describe('placeNotes', () => {
  it('covers a sentence that runs over two lines', () => {
    const { page, box } = placed('You shed bright light.');
    expect(page).toBe(3);
    expect(box!.y).toBeCloseTo(0.2);
    expect(box!.height).toBeCloseTo(0.03);
  });

  it('looks under the entry\'s own heading first', () => {
    expect(placed('You shed bright light.', 'Ashfolk').box!.y).toBeCloseTo(0.6);
  });

  it('leaves a note alone where the sentence is not on the page', () => {
    expect(placed('You grow wings.')).toEqual(
      { kind: 'unmapped-mechanic', field: 'features', sentence: 'You grow wings.' });
  });
});
