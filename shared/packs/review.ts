import type { PackClass, PackEffect, PackFeature, PackFile, PackSource } from '../models/ContentPack';
import type { DraftNote, EntryStatus } from '../pdf-import/types';

/** A rulebook as read, before the player lets it into the app. */

export const REVIEW_KINDS = [
  'classes', 'species', 'backgrounds', 'feats', 'spells', 'items', 'invocations', 'metamagics',
] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export interface ReviewEntry {
  id: string;
  kind: ReviewKind;
  entry: { key: string; name: string } & Record<string, unknown>;
  page: number;
  status: EntryStatus;
  notes: DraftNote[];
  leftOut?: boolean;
  edited?: boolean;
  /** Effects the entry's actions open. */
  effects?: PackEffect[];
}

export interface ReviewDraft { name: string; source: PackSource; entries: ReviewEntry[] }

/** The pack an import takes: nothing missing or left out, one entry to a key. */
export function packFile(source: PackSource, entries: ReviewEntry[]): PackFile {
  const file: PackFile = { format: 'ember-codex.pack', formatVersion: 1, source };
  for (const kind of REVIEW_KINDS) {
    const whole = new Map<string, ReviewEntry['entry']>();
    for (const one of entries) {
      const wanted = one.kind === kind && one.status !== 'missing' && !one.leftOut;
      if (wanted && !whole.has(one.entry.key)) {
        whole.set(one.entry.key, one.entry);
      }
    }
    if (whole.size > 0) {
      Object.assign(file, { [kind]: [...whole.values()] });
    }
  }
  const opened = entries.filter((one) => one.status !== 'missing' && !one.leftOut
    && (file[one.kind] as unknown[] | undefined)?.includes(one.entry)).flatMap((one) => one.effects ?? []);
  if (opened.length > 0) {
    file.effects = opened;
  }
  if (file.classes) {
    const spells = new Set((file.spells ?? []).map((spell) => spell.key));
    file.classes = file.classes.map((one) => withHeldSpells(one, spells));
  }
  return file;
}

/** A feature grants the pack's own spells only where the pack holds them. */
function withHeldSpells(one: PackClass, spells: Set<string>): PackClass {
  const held = (feature: PackFeature): PackFeature => {
    if (!feature.grantedSpells) {
      return feature;
    }
    const grantedSpells = feature.grantedSpells.filter(({ spell }) => spell.includes('/') || spells.has(spell));
    return { ...feature, grantedSpells };
  };
  return {
    ...one,
    ...(one.features && { features: one.features.map(held) }),
    ...(one.subclasses && { subclasses: one.subclasses.map((subclass) =>
      ({ ...subclass, features: (subclass.features ?? []).map(held) })) }),
  };
}

export function reviewCounts(entries: ReviewEntry[]): Record<EntryStatus, number> {
  const counts = { good: 0, check: 0, missing: 0 };
  for (const { status, leftOut } of entries) {
    if (!leftOut) {
      counts[status]++;
    }
  }
  return counts;
}
