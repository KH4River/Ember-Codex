import { describe, expect, it } from 'vitest';

import {
  addCustomDie,
  addDie,
  changeModifier,
  diceRows,
  emptyFreeRoll,
  loggedRolls,
  parseSides,
  poolFormula,
  removeDie,
  rollLine,
  rollPool,
  type FreeRollState,
} from './freeRoll';

function countOf(state: FreeRollState, sides: number): number | undefined {
  return diceRows(state).find((row) => row.sides === sides)?.count;
}

function added(sides: number, times: number): FreeRollState {
  let state = emptyFreeRoll();
  for (let index = 0; index < times; index++) state = addDie(state, sides);
  return state;
}

const HIGHEST = () => 0.999999;

describe('free roll', () => {
  it('offers the usual sizes, none picked', () => {
    expect(diceRows(emptyFreeRoll())).toEqual(
      [4, 6, 8, 10, 12, 20, 100].map((sides) => ({ sides, count: 0 })),
    );
  });

  it('adds and takes away dice of a size, between none and a hundred', () => {
    expect(countOf(added(6, 3), 6)).toBe(3);
    expect(countOf(removeDie(added(6, 3), 6), 6)).toBe(2);
    expect(countOf(removeDie(emptyFreeRoll(), 6), 6)).toBe(0);
    expect(countOf(added(6, 101), 6)).toBe(100);
  });

  it('reads a number of sides from 2 to 1000', () => {
    expect(parseSides(' 30 ')).toBe(30);
    expect(parseSides('2')).toBe(2);
    expect(parseSides('1000')).toBe(1000);
    for (const text of ['', '1', '1001', '3.5', '-6', 'six']) {
      expect(parseSides(text), text).toBeNull();
    }
  });

  it('adds a custom die in its place by size, and keeps the size once it is taken away', () => {
    const state = addCustomDie(emptyFreeRoll(), '7');

    expect(diceRows(state).map((row) => row.sides)).toEqual([4, 6, 7, 8, 10, 12, 20, 100]);
    expect(countOf(state, 7)).toBe(1);
    expect(countOf(removeDie(state, 7), 7)).toBe(0);
  });

  it('counts a custom die of a usual size, or one already there, as one more of it', () => {
    const state = addCustomDie(addCustomDie(addCustomDie(emptyFreeRoll(), '6'), '7'), '7');

    expect(diceRows(state)).toHaveLength(8);
    expect(countOf(state, 6)).toBe(1);
    expect(countOf(state, 7)).toBe(2);
  });

  it('ignores a custom die it cannot read', () => {
    const state = emptyFreeRoll();

    expect(addCustomDie(state, 'x')).toBe(state);
  });

  it('holds the modifier to a hundred either way', () => {
    expect(changeModifier(emptyFreeRoll(), -1).modifier).toBe(-1);
    expect(changeModifier(emptyFreeRoll(), 500).modifier).toBe(100);
    expect(changeModifier(emptyFreeRoll(), -500).modifier).toBe(-100);
  });

  it('writes the pool by size with its modifier', () => {
    const state = addDie(added(20, 1), 6);

    expect(poolFormula(emptyFreeRoll())).toBe('');
    expect(poolFormula(state)).toBe('1d6 + 1d20');
    expect(poolFormula(changeModifier(state, 2))).toBe('1d6 + 1d20 + 2');
    expect(poolFormula(changeModifier(state, -2))).toBe('1d6 + 1d20 - 2');
  });

  it('rolls every die and adds the modifier once', () => {
    const state = changeModifier(addDie(added(6, 2), 20), 3);

    const [roll] = rollPool(state, HIGHEST).history;

    expect(roll).toEqual({
      label: '2d6 + 1d20 + 3',
      dice: [
        { sides: 6, value: 6 },
        { sides: 6, value: 6 },
        { sides: 20, value: 20 },
      ],
      modifier: 3,
      total: 35,
      extra: [],
    });
    expect(rollLine(roll)).toBe('2d6 + 1d20 + 3 → 35');
  });

  it('keeps the last five rolls, newest first', () => {
    let state = added(6, 1);
    for (let turn = 1; turn <= 6; turn++) {
      state = rollPool(changeModifier(state, 1), HIGHEST);
    }

    expect(state.history.map((roll) => roll.total)).toEqual([12, 11, 10, 9, 8]);
  });

  it('leaves the newest roll out of the list while its dice still tumble', () => {
    const state = rollPool(rollPool(added(6, 1), HIGHEST), HIGHEST);

    expect(loggedRolls(state, false)).toHaveLength(2);
    expect(loggedRolls(state, true)).toEqual(state.history.slice(1));
  });

  it('rolls nothing without dice', () => {
    const state = changeModifier(emptyFreeRoll(), 4);

    expect(rollPool(state, HIGHEST)).toBe(state);
  });
});
