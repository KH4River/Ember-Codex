import { describe, expect, it } from 'vitest';

import type { PackFeature } from '../models/ContentPack';
import { readUses } from './featureUses';

const owner = { key: 'lamplighter', name: 'Lamplighter' };
const column = (name: string, value: (level: number) => number) =>
  ({ name, values: Array.from({ length: 20 }, (_, i) => String(value(i + 1))) });
const columns = [
  column('Glows', (level) => (level < 6 ? 2 : 3)),
  column('Oil Points', (level) => level),
];
const uses = (description: string, level = 2) =>
  readUses({ key: 'lamplighter-glow', name: 'Glow', level, description } as PackFeature, owner, columns);
const long = { event: 'long_rest' };
const short = { event: 'short_rest' };

describe('readUses', () => {
  it.each([
    ['once', 'Once you use this feature, you can’t use it again until you finish a Long Rest.', [long]],
    ['either rest', 'Once you use it, you can\'t do so again until you finish a Short or Long Rest.', [short, long]],
    ['before', 'You can cast it free, but you must finish a Long Rest before you can do so again.', [long]],
    ['ability back', 'You can cast it once, and you regain the ability to do so when you finish a Long Rest.', [long]],
  ])('reads a single use: %s', (_, text, recovery) => {
    expect(uses(text)).toEqual({
      open: [],
      resource: { key: 'lamplighter-glow', name: 'Glow', max: [{ kind: 'constant', amount: 1 }], recovery },
    });
  });

  it('reads uses equal to a modifier', () => {
    expect(uses('You can use this feature a number of times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.').resource)
      .toMatchObject({ max: [{ kind: 'ability_modifier', ability: 'WIS' }], minimum: 1, recovery: [long] });
  });

  it('counts uses from the column the text names', () => {
    expect(uses('You can glow twice. You regain one expended use when you finish a Short Rest, and you regain all expended uses when you finish a Long Rest. You gain more uses at certain levels, as shown in the Glows column of the Lamplighter Features table.'))
      .toMatchObject({
        open: [], column: 'Glows',
        resource: { max: [], maxByLevel: [{ level: 2, max: 2 }, { level: 6, max: 3 }], recovery: [{ ...short, amount: 1 }, long] },
      });
  });

  it('names a pool of points by its column', () => {
    expect(uses('You gain more points, as shown in the Oil Points column of the Lamplighter Features table. You regain all expended Oil Points when you finish a Long Rest.').resource)
      .toMatchObject({ name: 'Oil Points', max: [{ kind: 'class_level', class: 'lamplighter' }], recovery: [long] });
  });

  it('reads the levels the text raises the uses at', () => {
    expect(uses('Once you use this feature, you can\'t do so again until you finish a Long Rest. You can use it twice before a Long Rest starting at level 13.', 9).resource)
      .toMatchObject({ maxByLevel: [{ level: 9, max: 1 }, { level: 13, max: 2 }] });
  });

  it('reads a use gained at a later level', () => {
    expect(uses('You can use your Glow twice. You regain all expended uses when you finish a Long Rest. You gain an additional use when you reach Lamplighter level 11.').resource)
      .toMatchObject({ maxByLevel: [{ level: 2, max: 2 }, { level: 11, max: 3 }] });
  });

  it('leaves a feature without a limit alone', () => {
    expect(uses('You expend one use of your Glow to shed light.')).toEqual({ open: [] });
  });

  it.each([
    ['a column that is not in the table', 'You gain more uses, as shown in the Wicks column of the table. You regain all expended uses when you finish a Long Rest.'],
    ['another pool', 'You regain all expended uses of Glow when you roll Initiative.'],
    ['another way to have it back', 'You can\'t use this feature again until you finish a Long Rest unless you expend a spell slot.'],
    ['two limits', 'You can\'t do so again until you finish a Long Rest. You can\'t use this benefit again until you finish a Long Rest.'],
  ])('says it could not read %s', (_, text) => {
    expect(uses(text).open).not.toEqual([]);
  });
});
