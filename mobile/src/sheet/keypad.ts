const LARGEST = 999;

/** The amount after one key of the number pad; null while nothing is typed. */
export function keypad(amount: number | null, key: number | 'back' | 'clear'): number | null {
  if (key === 'clear') {
    return null;
  }
  if (key === 'back') {
    return Math.floor((amount ?? 0) / 10) || null;
  }
  const next = (amount ?? 0) * 10 + key;
  if (next > LARGEST) {
    return amount;
  }
  return next;
}
