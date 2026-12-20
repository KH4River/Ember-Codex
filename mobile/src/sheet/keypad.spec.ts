import { describe, expect, it } from 'vitest';

import { keypad } from './keypad';

describe('keypad', () => {
  it('appends digits', () => {
    expect(keypad(0, 7)).toBe(7);
    expect(keypad(7, 0)).toBe(70);
  });

  it('tells a typed 0 from nothing typed', () => {
    expect(keypad(null, 0)).toBe(0);
    expect(keypad(0, 0)).toBe(0);
  });

  it('never goes above 999', () => {
    expect(keypad(99, 9)).toBe(999);
    expect(keypad(999, 1)).toBe(999);
    expect(keypad(100, 0)).toBe(100);
  });

  it('erases the last digit and clears', () => {
    expect(keypad(123, 'back')).toBe(12);
    expect(keypad(1, 'back')).toBeNull();
    expect(keypad(123, 'clear')).toBeNull();
  });
});
