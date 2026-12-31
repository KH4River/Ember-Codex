import type { PackFeature, PackSpecies } from '../models/ContentPack';
import type { ReviewEntry } from '../packs/review';
import { grade } from './grade';
import { withRules } from './entryMechanics';
import { accepted } from './proposals';
import type { DraftNote } from './types';
import { withMechanics } from './speciesMechanics';

/** An entry whose text the player changed, translated and judged again, so
 *  nothing stays that the old words gave and nothing new passes unread. */
export function rejudged(entry: ReviewEntry, field: string): ReviewEntry {
  if (entry.kind === 'species' && field === 'features') {
    return takenAgain(species(unjudged(entry)), entry.taken);
  }
  const { kind } = entry;
  // A Metamagic's text names its price, which must still be the header's.
  const judged = field === 'description' || (kind === 'metamagics' && field === 'cost');
  if ((kind === 'feats' || kind === 'invocations' || kind === 'metamagics') && judged) {
    return takenAgain(withRules(kind, bareProse(unjudged(entry), kind), entry.spells ?? []), entry.taken);
  }
  return entry;
}

/** The player's yes holds for as long as the sentence it answered does. */
function takenAgain(entry: ReviewEntry, taken: DraftNote[] = []): ReviewEntry {
  let made: ReviewEntry = { ...entry, taken: undefined };
  for (const answered of taken) {
    const at = made.notes.findIndex((note) => note.detail === answered.detail);
    if (at < 0) {
      continue;
    }
    const notes = made.notes.map((note, i) => (i === at ? { ...note, proposal: answered.proposal } : note));
    made = accepted({ ...made, notes }, at) ?? made;
  }
  return made;
}

/** What the translator adds to each kind, to be taken off before it runs again. */
const ADDED = {
  feats: ['effects', 'choices'], invocations: ['effects', 'freeSpells', 'resources'], metamagics: ['effect'],
};

function bareProse(entry: ReviewEntry, kind: keyof typeof ADDED): ReviewEntry {
  const kept = Object.entries(entry.entry).filter(([name]) => !ADDED[kind].includes(name));
  return { ...entry, entry: Object.fromEntries(kept) as ReviewEntry['entry'] };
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
