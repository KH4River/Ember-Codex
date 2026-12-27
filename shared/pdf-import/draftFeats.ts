import type { FeatCategory, PackFeat } from '../models/ContentPack';
import { bookLines, mend } from './bookLines';
import { grade } from './grade';
import { inPageOrder } from './modelTables';
import { nameNotes, nameWords } from './names';
import { slug, squeeze, titleCase, toParagraphs } from './prose';
import { headedEntries, type HeadedEntry } from './sections';
import { teamEntries } from './teamEntries';
import type { DraftEntry, DraftNote, Line, PdfBook } from './types';

/** The line under a feat's name, without spaces. */
const HEADER = /^(origin|general|fightingstyle|epicboon)feat(\(|$)/;
const CATEGORIES: Record<string, FeatCategory> = {
  origin: 'origin', general: 'general', fightingstyle: 'fighting_style', epicboon: 'epic_boon',
};
/** The classes whose features a fighting style or spellcasting prerequisite means. */
const HOLDERS: [RegExp, string, string[]][] = [
  [/^fightingstylefeature$/, 'fighting-style', ['fighter', 'paladin', 'ranger']],
  [/^spellcasting(orpactmagic)?feature$/, 'spellcasting',
    ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'wizard']],
];
const PARAGRAPH = /^•/;

export function draftFeats(
  book: PdfBook, knownWords: Set<string>, seen: Map<number, Line[]> = new Map(),
): DraftEntry<PackFeat>[] {
  const read = (lines: Line[]) => headedEntries(lines, HEADER).map(draftFeat);
  const lines = bookLines(book.pages);
  const names = nameWords(book, lines, knownWords);
  const script = read(lines).map((one) => checkName(one, names));
  return teamEntries(script, read(mend(inPageOrder(seen))), { knownWords, scanned: book.scanned === true });
}

function checkName(feat: DraftEntry<PackFeat>, words: Set<string>): DraftEntry<PackFeat> {
  const notes = [...feat.notes, ...nameNotes({ name: feat.entry.name, field: 'name', page: feat.page }, { words, settled: [] })];
  return { ...feat, notes, status: grade(notes) };
}

function draftFeat({ name: nameLine, header, body }: HeadedEntry): DraftEntry<PackFeat> {
  const name = nameOf(nameLine.text);
  const category = CATEGORIES[HEADER.exec(squeeze(header))![1]!]!;
  const prerequisites = readPrerequisites(header);
  const description = toParagraphs(body, PARAGRAPH);
  const notes = [...prerequisites.notes];
  if (!description) {
    notes.push({ kind: 'not-found', field: 'description' });
  }
  return {
    entry: {
      key: slug(name),
      name,
      category,
      ...prerequisites.values,
      ...(/repeatable\./.test(squeeze(description)) && { repeatable: true }),
      description,
    },
    page: nameLine.page,
    status: grade(notes),
    notes,
  };
}

export function nameOf(written: string): string {
  if (written === written.toUpperCase()) {
    return titleCase(written);
  }
  return written;
}

type Prerequisites = Partial<Pick<PackFeat, 'minLevel' | 'featurePrereqs' | 'prereqText'>>;

function readPrerequisites(header: string): { values: Prerequisites; notes: DraftNote[] } {
  const written = /\(\s*prerequisite\s*:\s*(.*)\)/i.exec(header)?.[1];
  const values: Prerequisites = {};
  const unread: string[] = [];
  for (const part of (written ?? '').split(',').map((one) => one.trim()).filter(Boolean)) {
    const level = /^level(\d+)\+?$/.exec(squeeze(part))?.[1];
    const holder = HOLDERS.find(([pattern]) => pattern.test(squeeze(part)));
    if (level) {
      values.minLevel = Number(level);
    } else if (holder) {
      const [, feature, classes] = holder;
      values.featurePrereqs = [{ choose: 1, from: classes.map((name) => `srd-5.2.1/${name}-${feature}`) }];
    } else {
      unread.push(part);
    }
  }
  if (unread.length === 0) {
    return { values, notes: [] };
  }
  values.prereqText = unread.join(', ');
  return { values, notes: [{ kind: 'unexpected-value', field: 'prereqText' }] };
}
