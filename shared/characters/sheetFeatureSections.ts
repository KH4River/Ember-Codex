import type { Translate } from '../packs/diagnostics';
import type { FeatureOwnerKind, SheetData, SheetFeatureContent } from '../models/Sheet';
import { trackerRows, type TrackerRow } from './sheetResources';
import { featureGroups } from './sheetViews';

export interface FeatureEntry {
  feature: SheetFeatureContent;
  pools: TrackerRow[];
}

export interface FeatureSection {
  kind: FeatureOwnerKind;
  kindLabel?: string;
  label: string;
  entries: FeatureEntry[];
}

export interface FeatureSections {
  sections: FeatureSection[];
  /** Pools whose feature is not drawn on the sheet. The sheet draws none. */
  unplaced: TrackerRow[];
}

/** The features by what grants them, each with the pools of limited uses it
 *  owns, and the features that have uses first. */
export function featureSections(sheet: SheetData, t: Translate): FeatureSections {
  const pools = trackerRows(sheet);
  const placed = new Set<TrackerRow>();

  function poolsOf(feature: SheetFeatureContent): TrackerRow[] {
    const own = pools.filter((_, index) => sheet.resources[index].featureRef === feature.ref);
    own.forEach((row) => placed.add(row));
    return own;
  }

  const sections = featureGroups(sheet, t).map((group) => {
    const entries = group.rows.map((feature) => ({ feature, pools: poolsOf(feature) }));
    const withUses = entries.filter((entry) => entry.pools.length > 0);
    const rest = entries.filter((entry) => entry.pools.length === 0);
    return {
      kind: group.kind,
      kindLabel: group.kindLabel,
      label: group.label,
      entries: [...withUses, ...rest],
    };
  });
  return { sections, unplaced: pools.filter((row) => !placed.has(row)) };
}
