const LARGEST = 999;

/** The amount after one key of the number pad. */
export function keypad(amount: number, key: number | 'back' | 'clear'): number {
  if (key === 'clear') {
    return 0;
  }
  if (key === 'back') {
    return Math.floor(amount / 10);
  }
  const next = amount * 10 + key;
  if (next > LARGEST) {
    return amount;
  }
  return next;
}
