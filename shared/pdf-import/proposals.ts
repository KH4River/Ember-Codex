import type { PackFeature, PackFeatureChoice, PackInvocationSpell, PackMetamagicEffect, PackEffect } from '../models/ContentPack';
import type { PackResource } from '../models/Sheet';
import type { ReviewEntry, ReviewKind } from '../packs/review';
import { freeCast, HOLDS } from './entryMechanics';
import { grade } from './grade';
import { effectsOf, mergeable } from './mergeParts';
import type { DraftNote } from './types';
import type { Part } from './wordings';

/** Puts a proposal the player accepts on the entry that raised it. */

export interface Holder {
  key: string;
  name: string;
  effects?: PackEffect[];
  choices?: PackFeatureChoice[];
  freeSpells?: PackInvocationSpell[];
  resources?: PackResource[];
  effect?: PackMetamagicEffect;
}

/** Null where an entry of the kind takes no proposal. */
const TAKES: Record<ReviewKind, (keyof Part)[] | null> = {
  ...HOLDS, species: ['effect', 'choice'],
  classes: null, spells: null, items: null, backgrounds: null,
};

/** The holder with the part on it; undefined where it would undo or repeat
 *  what the holder already gives. */
export function applied(holder: Holder, part: Part): Holder | undefined {
  const { effect, choice, free, cast } = part;
  let made: Holder = { ...holder };
  if (effect) {
    const { key: _, name: __, baseValue: ___, ...held } = holder.effects?.[0] ?? ({} as Partial<PackEffect>);
    if (!mergeable([held, effect])) {
      return undefined;
    }
    made = { ...made, ...effectsOf(holder, [held, effect]) };
  }
  if (choice) {
    if (holder.choices?.some((one) => one.key === choice.key)) {
      return undefined;
    }
    made.choices = [...(holder.choices ?? []), choice];
  }
  if (free) {
    if (holder.freeSpells?.length || (part.pool && holder.resources?.length)) {
      return undefined;
    }
    made = { ...made, ...freeCast(holder, part, false) };
  }
  if (cast) {
    if (Object.keys(cast).some((field) => field in (holder.effect ?? {}))) {
      return undefined;
    }
    made.effect = { ...holder.effect, ...cast };
  }
  return made;
}

function onEntry(entry: ReviewEntry, note: DraftNote, part: Part): ReviewEntry['entry'] | undefined {
  if (entry.kind !== 'species') {
    return applied(entry.entry as Holder, part) as ReviewEntry['entry'] | undefined;
  }
  const species = entry.entry as unknown as Holder & { features: PackFeature[] };
  const at = species.features.findIndex((one) => `${one.name}: ${note.sentence}` === note.detail);
  const made = at < 0 ? undefined : applied(species.features[at] as Holder, part);
  if (!made) {
    return undefined;
  }
  return { ...species, features: species.features.map((one, i) => (i === at ? made as PackFeature : one)) } as unknown as ReviewEntry['entry'];
}

/** The entry with one note's proposal accepted, or undefined where it cannot be. */
export function accepted(entry: ReviewEntry, index: number): ReviewEntry | undefined {
  const note = entry.notes[index];
  const takes = TAKES[entry.kind];
  const part = note?.proposal;
  if (!note || !part || !takes || !Object.keys(part).every((field) => field === 'pool' || takes.includes(field as keyof Part))) {
    return undefined;
  }
  const made = onEntry(entry, note, part);
  if (!made) {
    return undefined;
  }
  const notes = entry.notes.filter((_, i) => i !== index);
  return { ...entry, entry: made, notes, status: grade(notes), taken: [...(entry.taken ?? []), note] };
}
