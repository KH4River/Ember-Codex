import type { Character, CoinKind, Coins } from '../models/Character';
import type { SheetData } from '../models/Sheet';

/** What each coin is worth in copper, largest first: a gold piece is 100, and
 *  the 2024 table gives platinum 10 gp, electrum 1/2, silver 1/10. */
export const COIN_VALUES: Record<CoinKind, number> = {
  pp: 1000,
  gp: 100,
  ep: 50,
  sp: 10,
  cp: 1,
};

export const COIN_KINDS = Object.keys(COIN_VALUES) as CoinKind[];

/** Change comes back in the coins of everyday play. */
const CHANGE: CoinKind[] = ['gp', 'sp', 'cp'];

function worth(coins: Coins): number {
  return COIN_KINDS.reduce((sum, kind) => sum + coins[kind] * COIN_VALUES[kind], 0);
}

/** Adds as much of `amount` as the change coins make to `coins`. */
function withChange(coins: Coins, amount: number): Coins {
  const next = { ...coins };
  let left = amount;
  for (const kind of CHANGE) {
    next[kind] += Math.floor(left / COIN_VALUES[kind]);
    left %= COIN_VALUES[kind];
  }
  return next;
}

/** The five counts. A total that they no longer add up to, such as one typed at
 *  creation, is read as gold, silver and copper. */
export function coinsOf(character: Pick<Character, 'goldCp' | 'coins'>): Coins {
  if (character.coins && worth(character.coins) === character.goldCp) return character.coins;
  return withChange({ pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }, character.goldCp);
}

/** Pays with the coin asked for, then with smaller ones, then by breaking the
 *  smallest coin that covers the rest. */
function paid(coins: Coins, kind: CoinKind, count: number): Coins {
  const next = { ...coins };
  const own = Math.min(count, next[kind]);
  next[kind] -= own;
  let left = (count - own) * COIN_VALUES[kind];
  for (const smaller of COIN_KINDS.filter((other) => COIN_VALUES[other] < COIN_VALUES[kind])) {
    const used = Math.min(next[smaller], Math.floor(left / COIN_VALUES[smaller]));
    next[smaller] -= used;
    left -= used * COIN_VALUES[smaller];
  }
  if (left === 0) return next;
  const broken = [...COIN_KINDS]
    .reverse()
    .find((other) => next[other] > 0 && COIN_VALUES[other] > left) as CoinKind;
  next[broken] -= 1;
  return withChange(next, COIN_VALUES[broken] - left);
}

function carrying(sheet: SheetData, coins: Coins): SheetData {
  return { ...sheet, character: { ...sheet.character, coins, goldCp: worth(coins) } };
}

/** Null when everything carried is worth less than the price. */
export function spendCoins(sheet: SheetData, kind: CoinKind, count: number): SheetData | null {
  if (count * COIN_VALUES[kind] > sheet.character.goldCp) return null;
  return carrying(sheet, paid(coinsOf(sheet.character), kind, count));
}

export function gainCoins(sheet: SheetData, kind: CoinKind, count: number): SheetData {
  const coins = coinsOf(sheet.character);
  return carrying(sheet, { ...coins, [kind]: coins[kind] + count });
}
