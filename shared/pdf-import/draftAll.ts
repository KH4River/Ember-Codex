import type { PackEffect, PackSpecies, PackTool } from '../models/ContentPack';
import type { ReviewKind } from '../packs/review';
import { bookLines, isCapitalsHeading, mend } from './bookLines';
import { draftBackgrounds } from './draftBackgrounds';
import type { SpellName } from './classParts';
import { draftClasses } from './draftClasses';
import { draftFeats } from './draftFeats';
import { draftItems, modelItems } from './draftItems';
import { draftMagicItems } from './draftMagicItems';
import { draftInvocations, draftMetamagics } from './draftOptions';
import { draftSpecies } from './draftSpecies';
import { withMechanics } from './speciesMechanics';
import { draftSpells } from './draftSpells';
import type { ItemName } from './equipment';
import { grade } from './grade';
import { inPageOrder } from './modelTables';
import { placeNotes } from './placeNotes';
import { inScriptSizes, nameNotes, nameWords, settleLines, withSettled, type NameCheck, type Named } from './names';
import { bodySize } from './prose';
import type { Readings } from './readings';
import { withRules, type ProseKind } from './entryMechanics';
import { teamEntries, type TeamRules } from './teamEntries';
import type { DraftClass, DraftEntry, DraftNote, DraftSpell, EntryBox, EntryStatus, Line, OutlineEntry, PdfBook } from './types';

export interface PackVocabulary { skills: string[]; items: ItemName[]; feats: ItemName[]; spells: ItemName[]; tools: PackTool[]; knownWords: Set<string> }

export interface Drafted {
  entry: { key: string; name: string };
  status: EntryStatus;
  notes: DraftNote[];
  page: number;
  effects?: PackEffect[];
  spells?: SpellName[];
  boxes?: EntryBox[];
}
export interface DraftedBook {
  found: Record<ReviewKind, Drafted[]>;
  classes: DraftClass[];
  /** The spells the bookmarks name that nothing read. */
  missed: OutlineEntry[];
}

/** The model reads only some pages and misses chapter headings, so its copy of
 *  a species ends a page after its name. */
const MODEL_SPECIES_SPAN = 1;

/** Every reader's entries, each name checked and each entry read twice where
 *  the model read its page. */
export function draftAll(book: PdfBook, vocabulary: PackVocabulary, readings: Readings): DraftedBook {
  const { knownWords } = vocabulary;
  const rules: TeamRules = { knownWords, scanned: book.scanned === true };
  const lines = bookLines(book.pages);
  const words = nameWords(book, lines, knownWords);
  const text = bodySize(lines);
  const isHeading = (line: Line) => line.size > text + 0.5 || isCapitalsHeading(line);
  const settled = settleLines(lines, words, readings.lines, isHeading);
  const check: NameCheck = { words, settled };
  const own = withSettled(lines, settled);
  const seen = inScriptSizes(mend(inPageOrder(readings.lines)), own, text);
  const both = <T>(script: DraftEntry<T>[], model: DraftEntry<T>[]) =>
    teamEntries(script.map((one) => withNameNotes(one, [], check)), model, rules);
  const twice = <T>(read: (from: Line[]) => DraftEntry<T>[]) => both(read(own), read(seen));
  const spells = draftSpells(book, knownWords, readings.lines, readings.entries);
  const { classes } = draftClasses(
    book, { ...vocabulary, spells: spellNames(spells.spells, vocabulary) }, readings, settled, { lines: seen, rules });
  const listed = spellNames(spells.spells, vocabulary);
  // The app's copy first, so leaving the book's duplicate out costs no cast.
  const named = [...listed.filter(({ ref }) => ref.includes('/')), ...listed.filter(({ ref }) => !ref.includes('/'))];
  const translated = (kind: ProseKind) => (drafted: Drafted) => withRules(kind, drafted, named);
  const species = draftSpecies(book, own).map((one) => withNameNotes(one, traitNames(one), check));
  const placed = (drafted: Drafted) => placeNotes(drafted, own);
  return {
    classes,
    missed: spells.missed,
    found: {
      classes: classes.map((one) => withNameNotes(asDrafted(one), one.named, check)),
      species: teamEntries(species, draftSpecies(book, seen, MODEL_SPECIES_SPAN), rules)
        .map(withMechanics).map(withTextNotes).map(placed),
      backgrounds: twice((from) => draftBackgrounds(book, vocabulary, from)),
      // Spells and feats check their own names, to know which to read twice.
      feats: draftFeats(book, knownWords, readings.lines).map(translated('feats')).map(withTextNotes).map(placed),
      spells: spells.spells.map(({ spell, ...read }) => withTextNotes({ entry: spell, ...read })),
      items: both([...draftItems(book, readings, own), ...draftMagicItems(book, own)],
        [...modelItems(book, readings, seen), ...draftMagicItems(book, seen)]).map(withTextNotes),
      invocations: twice((from) => draftInvocations(book, from)).map(translated('invocations')).map(withTextNotes).map(placed),
      metamagics: twice((from) => draftMetamagics(book, from)).map(translated('metamagics')).map(withTextNotes).map(placed),
    },
  };
}

function traitNames({ entry: { features = [] } }: DraftEntry<PackSpecies>): Named[] {
  return features.map(({ name }) => ({ name, field: 'features' }));
}

/** The spells a class may name: the book's own, then the app's. */
function spellNames(own: DraftSpell[], { spells }: PackVocabulary): SpellName[] {
  return [
    ...own.filter(({ status }) => status !== 'missing').map(({ spell }) => ({ name: spell.name, ref: spell.key })),
    ...spells.map(({ key, name }) => ({ name, ref: `srd-5.2.1/${key}` })),
  ];
}

/** The rows of a table or a stat block do not survive as prose, so a text that
 *  names one may not be whole. One with a heading inside runs on into what follows it. */
function withTextNotes(drafted: Drafted): Drafted {
  const { key: _, name: __, ...rest } = drafted.entry;
  const text = JSON.stringify(rest);
  let read = drafted;
  if (/\btables?\b|\bstat block/i.test(text)) {
    read = noted(read, { kind: 'unread-text', field: 'table' });
  }
  if (/\p{Lu}{5}/u.test(text)) {
    read = noted(read, { kind: 'may-hold-another-entry', field: 'description' });
  }
  return read;
}

function noted(drafted: Drafted, note: DraftNote): Drafted {
  const notes = [...drafted.notes, note];
  return { ...drafted, notes, status: grade(notes) };
}

function asDrafted({ class: entry, status, notes, page }: DraftClass): Drafted {
  return { entry, status, notes, page };
}

function withNameNotes<T extends Drafted>(drafted: T, inside: Named[], check: NameCheck): T {
  const named: Named[] = [{ name: drafted.entry.name, field: 'name', page: drafted.page }, ...inside];
  const notes = [...drafted.notes, ...named.flatMap((one) => nameNotes(one, check))];
  return { ...drafted, notes, status: grade(notes) };
}
