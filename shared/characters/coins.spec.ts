import { describe, expect, it } from 'vitest';

import { sheetWith } from '../testing/sheet-fixture';
import { coinsOf, gainCoins, spendCoins } from './coins';

const purse = (change = {}) => ({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0, ...change });

const carrying = (coins: ReturnType<typeof purse>, goldCp: number) => {
  const sheet = sheetWith();
  return { ...sheet, character: { ...sheet.character, coins, goldCp } };
};

describe('coins', () => {
  it('splits a total with no counts into gold, silver and copper', () => {
    expect(coinsOf({ goldCp: 1234 })).toEqual(purse({ gp: 12, sp: 3, cp: 4 }));
  });

  it('splits again when the total no longer matches the counts', () => {
    expect(coinsOf({ goldCp: 100, coins: purse({ pp: 3 }) })).toEqual(purse({ gp: 1 }));
  });

  it('keeps the counts that add up', () => {
    expect(coinsOf({ goldCp: 1050, coins: purse({ pp: 1, ep: 1 }) })).toEqual(
      purse({ pp: 1, ep: 1 })
    );
  });

  it('breaks gold when there is not enough silver', () => {
    const next = spendCoins(carrying(purse({ gp: 20, sp: 2 }), 2020), 'sp', 5);
    expect(next?.character.coins).toEqual(purse({ gp: 19, sp: 7 }));
    expect(next?.character.goldCp).toBe(1970);
  });

  it('uses smaller coins before breaking a larger one', () => {
    const next = spendCoins(carrying(purse({ sp: 9, cp: 15 }), 105), 'gp', 1);
    expect(next?.character.coins).toEqual(purse({ cp: 5 }));
  });

  it('gives change for platinum in gold', () => {
    const next = spendCoins(carrying(purse({ pp: 1 }), 1000), 'gp', 3);
    expect(next?.character.coins).toEqual(purse({ gp: 7 }));
  });

  it('refuses more than everything is worth', () => {
    expect(spendCoins(carrying(purse({ gp: 1 }), 100), 'pp', 1)).toBeNull();
  });

  it('adds what is gained to that coin', () => {
    const next = gainCoins(carrying(purse({ gp: 1 }), 100), 'ep', 2);
    expect(next.character.coins).toEqual(purse({ gp: 1, ep: 2 }));
    expect(next.character.goldCp).toBe(200);
  });
});
