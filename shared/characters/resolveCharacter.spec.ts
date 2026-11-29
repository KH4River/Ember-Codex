import { describe, expect, it } from 'vitest';

import { backgroundAsiProblem } from './resolveCharacter';

/** A background offers +2/+1 or +1/+1/+1, and the pairs must be different
 *  abilities. The shape lives here rather than in a CHECK because the rows are
 *  a list, not a column. */
describe('background ability distribution', () => {
  it('accepts +2/+1 and +1/+1/+1', () => {
    expect(
      backgroundAsiProblem([
        { ability: 'STR', bonus: 2 },
        { ability: 'CON', bonus: 1 },
      ]),
    ).toBeNull();
    expect(
      backgroundAsiProblem([
        { ability: 'STR', bonus: 1 },
        { ability: 'CON', bonus: 1 },
        { ability: 'WIS', bonus: 1 },
      ]),
    ).toBeNull();
  });

  it('rejects a total that is not three points', () => {
    expect(backgroundAsiProblem([{ ability: 'STR', bonus: 2 }])).toBe(
      'must apply its background bonuses as +2/+1 or +1/+1/+1',
    );
  });

  it('rejects two bonuses on one ability', () => {
    expect(
      backgroundAsiProblem([
        { ability: 'STR', bonus: 1 },
        { ability: 'STR', bonus: 1 },
      ]),
    ).toBe('applies two background bonuses to the same ability');
  });

  it('rejects +2/+2', () => {
    expect(
      backgroundAsiProblem([
        { ability: 'STR', bonus: 2 },
        { ability: 'CON', bonus: 2 },
      ]),
    ).toBe('must apply its two background bonuses as +2/+1');
  });
});
