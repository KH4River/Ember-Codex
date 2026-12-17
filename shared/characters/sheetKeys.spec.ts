import { describe, expect, it } from 'vitest';
import { movedIndex, viewForKey } from './sheetKeys';

describe('sheet keys', () => {
  it('opens the view in the pressed position', () => {
    expect(viewForKey('1', ['overview', 'actions'])).toBe('overview');
    expect(viewForKey('2', ['overview', 'actions'])).toBe('actions');
    expect(viewForKey('3', ['overview', 'actions'])).toBeNull();
    expect(viewForKey('a', ['overview', 'actions'])).toBeNull();
  });

  it('moves between rows and stops at either end', () => {
    expect(movedIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(movedIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(movedIndex(2, 'ArrowDown', 3)).toBe(2);
    expect(movedIndex(0, 'ArrowUp', 3)).toBe(0);
    expect(movedIndex(0, 'ArrowDown', 0)).toBe(-1);
  });
});
