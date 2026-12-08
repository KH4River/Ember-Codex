import { describe, expect, it } from 'vitest';

import { d20Faces, planRoll } from './advantage';

const none = { advantage: false, disadvantage: false };
const up = { advantage: true, disadvantage: false };
const down = { advantage: false, disadvantage: true };
const both = { advantage: true, disadvantage: true };

describe('planRoll', () => {
  it('rolls one die under never, and asks when an effect disagrees', () => {
    expect(planRoll('never', none)).toEqual({ mode: 'normal', ask: false });
    expect(planRoll('never', up)).toEqual({ mode: 'advantage', ask: true });
    expect(planRoll('never', down)).toEqual({ mode: 'disadvantage', ask: true });
    expect(planRoll('never', both)).toEqual({ mode: 'normal', ask: true });
  });

  it('always asks under ask, preselecting what the effects grant', () => {
    expect(planRoll('ask', none)).toEqual({ mode: 'normal', ask: true });
    expect(planRoll('ask', up)).toEqual({ mode: 'advantage', ask: true });
    expect(planRoll('ask', down)).toEqual({ mode: 'disadvantage', ask: true });
    expect(planRoll('ask', both)).toEqual({ mode: 'normal', ask: true });
  });

  it('takes advantage under always, and asks when an effect disagrees', () => {
    expect(planRoll('always', none)).toEqual({ mode: 'advantage', ask: false });
    expect(planRoll('always', up)).toEqual({ mode: 'advantage', ask: false });
    expect(planRoll('always', down)).toEqual({ mode: 'normal', ask: true });
    expect(planRoll('always', both)).toEqual({ mode: 'normal', ask: true });
  });
});

describe('d20Faces', () => {
  it('counts a single die', () => {
    expect(d20Faces({ dice: [12], natural: 12 })).toEqual([{ value: 12, kept: false, counted: true }]);
  });

  it('marks the kept die where it landed', () => {
    expect(d20Faces({ dice: [7, 15], natural: 15 })).toEqual([
      { value: 7, kept: false, counted: false },
      { value: 15, kept: true, counted: true },
    ]);
    expect(d20Faces({ dice: [7, 15], natural: 7 })).toEqual([
      { value: 7, kept: true, counted: true },
      { value: 15, kept: false, counted: false },
    ]);
  });

  it('keeps both of two equal dice but counts one', () => {
    expect(d20Faces({ dice: [9, 9], natural: 9 })).toEqual([
      { value: 9, kept: true, counted: true },
      { value: 9, kept: true, counted: false },
    ]);
  });
});
