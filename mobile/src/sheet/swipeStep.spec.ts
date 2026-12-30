import { describe, expect, it } from 'vitest';

import { swipeStep } from './swipeStep';

describe('the page a release turns to', () => {
  it('turns past a quarter of the width', () => {
    expect(swipeStep(-100, 0, 360)).toBe(1);
    expect(swipeStep(100, 0, 360)).toBe(-1);
    expect(swipeStep(-90, 0, 360)).toBe(0);
  });

  it('turns on a short quick flick', () => {
    expect(swipeStep(-40, -0.8, 360)).toBe(1);
    expect(swipeStep(40, 0.8, 360)).toBe(-1);
  });

  it('stays when the finger flicks back', () => {
    expect(swipeStep(-40, 0.8, 360)).toBe(0);
  });
});
