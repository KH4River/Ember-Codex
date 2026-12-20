/** The number keys open the views in the order their tabs are shown. */
export function viewForKey<View>(key: string, views: readonly View[]): View | null {
  if (!/^[1-9]$/.test(key)) {
    return null;
  }
  return views[Number(key) - 1] ?? null;
}

/** The row an arrow lands on; -1 when the list has no rows. */
export function movedIndex(index: number, key: 'ArrowUp' | 'ArrowDown', count: number): number {
  if (count === 0) {
    return -1;
  }
  let step = 1;
  if (key === 'ArrowUp') {
    step = -1;
  }
  return Math.min(Math.max(index + step, 0), count - 1);
}
