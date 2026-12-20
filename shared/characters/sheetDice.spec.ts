import { readFileSync } from 'node:fs';

import { EN } from '../i18n/en';
import { translate } from '../i18n/messages';
import { seededRandom } from './combat';
import {
  d20Dice,
  d20Formula,
  diceSides,
  diceSum,
  randomFace,
  tumbles,
  type RollLine,
  spokenPair,
} from './sheetDice';

const line: RollLine = {
  label: 'Fire',
  dice: [
    { sides: 20, value: 1 },
    { sides: 6, value: 1 },
  ],
  modifier: 2,
  total: 4,
};

describe('randomFace', () => {
  it('stays within 1..sides for any source value', () => {
    expect(randomFace(6, () => 0)).toBe(1);
    expect(randomFace(6, () => 0.999999)).toBe(6);
    expect(randomFace(20, () => 0.5)).toBe(11);
  });
});

describe('tumbles', () => {
  it('gives the same faces for the same seed', () => {
    const first = tumbles(line, seededRandom('x'));
    const second = tumbles(line, seededRandom('x'));
    expect(first).toEqual(second);
  });

  it('keeps every face within its die and changes nothing else', () => {
    const result = tumbles(line, seededRandom('y'));
    result.dice.forEach((die, index) => {
      expect(die.sides).toBe(line.dice[index].sides);
      expect(die.value).toBeGreaterThanOrEqual(1);
      expect(die.value).toBeLessThanOrEqual(die.sides);
    });
    expect(result.label).toBe('Fire');
    expect(result.modifier).toBe(2);
    expect(result.total).toBe(4);
  });

  it('leaves its input untouched', () => {
    const input = structuredClone(line);
    tumbles(input, seededRandom('z'));
    expect(input).toEqual(line);
  });
});

describe('d20 dice', () => {
  it('shows one die for a plain roll', () => {
    expect(d20Dice({ dice: [14], natural: 14 })).toEqual([{ sides: 20, value: 14 }]);
    expect(d20Formula(1)).toBe('d20');
  });

  it('shows both dice for advantage and marks the kept one', () => {
    const dice = d20Dice({ dice: [4, 17], natural: 17 });
    expect(dice).toEqual([
      { sides: 20, value: 4, kept: false, counted: false },
      { sides: 20, value: 17, kept: true, counted: true },
    ]);
    expect(d20Formula(2)).toBe('2d20');
    expect(diceSum(dice)).toBe(17);
  });
});

describe('diceSum and diceSides', () => {
  it('sums only the dice that count', () => {
    expect(
      diceSum([
        { sides: 6, value: 3 },
        { sides: 6, value: 5, counted: false },
        { sides: 6, value: 2, counted: true },
      ]),
    ).toBe(5);
  });

  it('reads the sides of a formula, defaulting to 20', () => {
    expect(diceSides('2d10')).toBe(10);
    expect(diceSides('D8')).toBe(8);
    expect(diceSides('')).toBe(20);
  });
});

describe('sheetDice.ts', () => {
  it('holds no ambient randomness', () => {
    const source = readFileSync(new URL('./sheetDice.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('Math.random');
  });
});

describe('spokenPair', () => {
  it('says which face counted', () => {
    const dice = [
      { sides: 20, value: 4, counted: false },
      { sides: 20, value: 15, counted: true },
    ];
    expect(spokenPair(dice, (message) => translate(EN, message))).toBe('kept 15, other 4');
  });
});
