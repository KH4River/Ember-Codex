import type { ContentEntries, ContentEntry, ContentKind } from '../models/Authoring';
import type {
  PackClass,
  PackFile,
  PackSource,
  PackSpell,
  PackSubclassEntry,
} from '../models/ContentPack';

/** The collection of a pack file that holds each kind of entry. */
const COLLECTIONS = {
  item: 'items',
  spell: 'spells',
  feat: 'feats',
  background: 'backgrounds',
  species: 'species',
  subclass: 'subclasses',
  class: 'classes',
  invocation: 'invocations',
  metamagic: 'metamagics',
} as const satisfies Record<ContentKind, keyof PackFile>;

export function emptyFile(source: PackSource): PackFile {
  return { format: 'ember-codex.pack', formatVersion: 1, source };
}

export function entriesOf<K extends ContentKind>(file: PackFile, kind: K): ContentEntries[K][] {
  return (file[COLLECTIONS[kind]] ?? []) as ContentEntries[K][];
}

/** A file holding one entry, so the checks written for a pack read it alone. */
export function entryFile(source: PackSource, kind: ContentKind, entry: ContentEntry): PackFile {
  return withEntries(emptyFile(source), kind, [entry]);
}

/** The file with the entry in place of the one that has its key. It goes first,
 *  so a problem names it by a path the player can follow. */
export function putEntry(file: PackFile, kind: ContentKind, entry: ContentEntry): PackFile {
  const next = dropEntry(file, kind, entry.key);
  if (kind === 'spell') return putSpell(next, entry as PackSpell);
  return withEntries(next, kind, [entry, ...entriesOf(next, kind)]);
}

export function dropEntry(file: PackFile, kind: ContentKind, key: string): PackFile {
  const lifted = liftSubclasses(file);
  const kept = entriesOf(lifted, kind).filter((entry) => entry.key !== key);
  const next = withEntries(lifted, kind, kept);
  if (kind !== 'spell') return next;
  return { ...next, classes: next.classes?.map((each) => withoutSpell(each, key)) };
}

function withEntries(file: PackFile, kind: ContentKind, entries: ContentEntry[]): PackFile {
  return { ...file, [COLLECTIONS[kind]]: entries };
}

/** A file nests a subclass under a class it declares. Beside them, every
 *  subclass is an entry like any other. */
function liftSubclasses(file: PackFile): PackFile {
  const nested: PackSubclassEntry[] = [];
  const classes = file.classes?.map(({ subclasses, ...owner }) => {
    for (const subclass of subclasses ?? []) nested.push({ ...subclass, class: owner.key });
    return owner;
  });
  return { ...file, classes, subclasses: [...(file.subclasses ?? []), ...nested] };
}

/** A class of the same file lists its spells on its own row, so the spell's
 *  classes are split between the two places. */
function putSpell(file: PackFile, spell: PackSpell): PackFile {
  const chosen = spell.classes ?? [];
  const own = new Set((file.classes ?? []).map((each) => each.key));
  return {
    ...file,
    spells: [{ ...spell, classes: chosen.filter((ref) => !own.has(ref)) }, ...(file.spells ?? [])],
    classes: file.classes?.map((each) => {
      if (!chosen.includes(each.key)) return each;
      return { ...each, spells: [...(each.spells ?? []), spell.key] };
    }),
  };
}

function withoutSpell(owner: PackClass, key: string): PackClass {
  return { ...owner, spells: owner.spells?.filter((spell) => spell !== key) };
}
