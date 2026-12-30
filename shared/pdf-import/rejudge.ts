import type { PackFeature, PackSpecies } from '../models/ContentPack';
import type { ReviewEntry } from '../packs/review';
import { grade } from './grade';
import { checked } from './selfCheck';
import { withMechanics } from './speciesMechanics';

/** An entry whose text the player changed, translated and judged again, so
 *  nothing stays that the old words gave and nothing new passes unread. */
export function rejudged(entry: ReviewEntry, field: string): ReviewEntry {
  if (entry.kind === 'species' && field === 'features') {
    return species(unjudged(entry));
  }
  const prose = entry.kind === 'feats' || entry.kind === 'invocations' || entry.kind === 'metamagics';
  if (prose && field === 'description') {
    return checked(unjudged(entry));
  }
  return entry;
}

/** Without the doubts its sentences raised. */
function unjudged(entry: ReviewEntry): ReviewEntry {
  const notes = entry.notes.filter((note) => note.sentence === undefined && note.kind !== 'duplicate-key');
  return { ...entry, notes, status: grade(notes) };
}

/** Without what the old text gave; the size pick comes from the header. */
function species({ effects: _, ...entry }: ReviewEntry): ReviewEntry {
  const { features = [] } = entry.entry as unknown as PackSpecies;
  const bare = features.map((feature): PackFeature => {
    if (feature.choices?.[0]?.key === 'size') {
      return feature;
    }
    const { key, name, level, description } = feature;
    return { key, name, level, description };
  });
  const read = withMechanics({ ...entry, entry: { ...entry.entry, features: bare } });
  return { ...entry, ...read, entry: { ...read.entry } };
}
