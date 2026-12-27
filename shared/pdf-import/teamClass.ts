import type { PackFeature, PackSubclass } from '../models/ContentPack';
import type { ClassBlock, FeatureBlock } from './classEntries';
import { textMechanics } from './classMechanics';
import { listed, packFeature, packSubclass, type ClassVocabulary } from './classParts';
import { readMulticlass } from './classTraining';
import { grade } from './grade';
import type { Named } from './names';
import { letterDistance, slug, slugLetters } from './prose';
import { teamFeatures, type TeamedFeatures } from './teamFeatures';
import type { DraftClass, DraftNote } from './types';

/** A subclass's name this close to another is the same one, misread. */
const MISREAD_LETTERS = 2;

/** A scan's class checked, feature by feature, against the model's reading. */
export function teamClass(
  draft: DraftClass, seen: ClassBlock | undefined, vocabulary: ClassVocabulary, knownWords: Set<string>,
): DraftClass {
  const packed = (owner: string, feature: FeatureBlock) => packFeature(owner, feature, vocabulary);
  const { key, castingProgression } = draft.class;
  const features = teamFeatures(
    draft.class.features ?? [], (seen?.features ?? []).map((one) => packed(key, one)), knownWords);
  const subclasses = teamSubclasses(
    draft.class.subclasses ?? [], (seen?.subclasses ?? []).map((one) => packSubclass(one, packed)), knownWords);
  const notes = [...draft.notes, ...teamNotes('features', features), ...subclasses.notes];
  const read = {
    ...draft.class, ...textMechanics(features.features, castingProgression),
    features: features.features, subclasses: subclasses.subclasses,
  };
  return withMulticlass({ ...draft, class: read, notes, named: renamed(draft.named, read) }, seen, vocabulary);
}

/** The names to check, as the two readings leave them. */
function renamed(named: Named[], { features, subclasses }: { features: PackFeature[]; subclasses: PackSubclass[] }): Named[] {
  const pages = new Map(named.map(({ name, page }) => [name, page]));
  const check = (field: string) => ({ name }: { name: string }): Named => {
    const page = pages.get(name);
    return { name, field, ...(page !== undefined && { page }) };
  };
  return [
    ...features.map(check('features')),
    ...subclasses.flatMap((one) => [one, ...(one.features ?? [])].map(check('subclasses'))),
  ];
}

function teamSubclasses(
  own: PackSubclass[], seen: PackSubclass[], knownWords: Set<string>,
): { subclasses: PackSubclass[]; notes: DraftNote[] } {
  const unmatched = new Set(seen);
  const notes: DraftNote[] = [];
  const subclasses = own.map((subclass) => {
    const other = counterpart(subclass, [...unmatched]);
    const teamed = teamFeatures(subclass.features ?? [], other?.features ?? [], knownWords);
    notes.push(...teamNotes('subclasses', teamed));
    if (!other) {
      return { ...subclass, features: teamed.features };
    }
    unmatched.delete(other);
    // The model takes no tagline or art for a heading, so its name stands.
    if (letterDistance(slugLetters(other.name), slugLetters(subclass.name)) > MISREAD_LETTERS) {
      notes.push({ kind: 'feature-differs', field: 'subclasses', detail: `"${subclass.name}" / "${other.name}"` });
    }
    const features = teamed.features.map((one) => ({ ...one, key: `${other.key}-${slug(one.name)}` }));
    return { ...subclass, name: other.name, key: other.key, features };
  });
  const added = [...unmatched];
  notes.push(...listed('model-filled', 'subclasses', added.map(({ name }) => name)));
  return { subclasses: [...subclasses, ...added], notes };
}

/** The same name, or else a feature or more in common. */
function counterpart(own: PackSubclass, seen: PackSubclass[]): PackSubclass | undefined {
  const letters = (one: { name: string }) => slugLetters(one.name);
  const held = new Set((own.features ?? []).map(letters));
  return seen.find((one) => letterDistance(letters(one), letters(own)) <= MISREAD_LETTERS)
    ?? seen.find((one) => (one.features ?? []).some((feature) => held.has(letters(feature))));
}

function teamNotes(field: string, { differing, once, added }: TeamedFeatures): DraftNote[] {
  return [
    ...differing.map((detail): DraftNote => ({ kind: 'feature-differs', field, detail })),
    ...listed('read-once', field, once),
    ...listed('model-filled', field, added),
  ];
}

/** What the class brings to a character of another, where either reading has it. */
function withMulticlass(draft: DraftClass, seen: ClassBlock | undefined, vocabulary: ClassVocabulary): DraftClass {
  const own = draft.class.multiclass;
  const other = readMulticlass(seen?.multiclass ?? [], draft.class.skillChoice, vocabulary.tools ?? []);
  const notes = draft.notes.filter((note) => note.field !== 'multiclass' || !other);
  if (!other && own) {
    notes.push({ kind: 'read-once', field: 'multiclass' });
  }
  if (other && !own) {
    notes.push({ kind: 'model-filled', field: 'multiclass' });
  }
  if (other && own && JSON.stringify(own) !== JSON.stringify(other)) {
    notes.push({ kind: 'readers-differ', field: 'multiclass', detail: JSON.stringify(own) });
  }
  const read = { ...draft.class };
  if (other) {
    read.multiclass = other;
  }
  return { ...draft, class: read, notes, status: grade(notes) };
}
