import type { BackgroundDetail, ContentChoice } from '../models/Character';

/** The 2024 background either names its Origin feat pool or leaves the choice
 *  open. An empty pool is not "no feat": it means any Origin feat, so the
 *  category list is the pool. */
export function originFeatPool(
  background: BackgroundDetail | undefined,
  originFeats: readonly ContentChoice[],
): ContentChoice[] {
  if (background === undefined) return [];
  if (background.originFeats.length > 0) return background.originFeats;
  return [...originFeats];
}
