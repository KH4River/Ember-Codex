import type { PackClass, PackEffect, PackFeature, PackFile, PackInvocation, PackSource } from '../models/ContentPack';
import type { SpellName } from '../pdf-import/classParts';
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
  /** The spells its text was found to name, for judging an edit of it. */
  spells?: SpellName[];
  /** Proposals the player accepted, to put back after an edit that keeps their sentence. */
  taken?: DraftNote[];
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
  const spells = new Set((file.spells ?? []).map((spell) => spell.key));
  if (file.invocations) {
    file.invocations = file.invocations.map((one) => withHeldCasts(one, spells));
  }
  if (file.classes) {
    file.classes = file.classes.map((one) => withHeldSpells(one, spells));
  }
  return file;
}

/** An invocation casts the pack's own spells only where the pack holds them. */
function withHeldCasts(one: PackInvocation, spells: Set<string>): PackInvocation {
  if (!one.freeSpells) {
    return one;
  }
  const held = one.freeSpells.filter(({ spell }) => spell.includes('/') || spells.has(spell));
  const dropped = one.freeSpells.filter((cast) => !held.includes(cast)).map((cast) => cast.resource);
  return {
    ...one, freeSpells: held,
    ...(one.resources && { resources: one.resources.filter((pool) => !dropped.includes(pool.key)) }),
  };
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

/** Where the list puts an entry: one whose every doubt has a proposal only
 *  needs the player's yes or no. */
export function groupOf({ status, notes }: ReviewEntry): EntryStatus | 'confirm' {
  if (status === 'check' && notes.length > 0 && notes.every((note) => note.proposal)) {
    return 'confirm';
  }
  return status;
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
