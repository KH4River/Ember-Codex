import { describe, expect, it } from 'vitest';

import { deepFreeze, sheetWith } from '../../../shared/testing/sheet-fixture';
import { setDeathSaves } from './deathPips';

const at = (successes: number, failures: number) => {
  const base = sheetWith();
  return deepFreeze(
    sheetWith({
      combat: {
        ...base.combat,
        deathSaveSuccesses: successes,
        deathSaveFailures: failures,
      },
    })
  );
};

const counts = (sheet: ReturnType<typeof sheetWith>) => [
  sheet.combat.deathSaveSuccesses,
  sheet.combat.deathSaveFailures,
];

describe('setDeathSaves', () => {
  it('sets the count to the pip tapped', () => {
    expect(counts(setDeathSaves(at(0, 0), 'success', 2))).toEqual([2, 0]);
    expect(counts(setDeathSaves(at(0, 3), 'failure', 1))).toEqual([0, 1]);
  });

  it('empties the last filled pip when it is tapped again', () => {
    expect(counts(setDeathSaves(at(1, 0), 'success', 1))).toEqual([0, 0]);
    expect(counts(setDeathSaves(at(0, 2), 'failure', 2))).toEqual([0, 1]);
  });
});
