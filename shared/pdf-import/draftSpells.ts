import type { PackEffect, PackSpell } from '../models/ContentPack';
import { bookLines, mend } from './bookLines';
import { grade } from './grade';
import { inPageOrder } from './modelTables';
import { nameNotes, nameWords } from './names';
import { letterDistance, slugLetters } from './prose';
import { confirmedSpell, isConfirmed, readingLines } from './reread';
import { findSpells, type SpellBlock, type SpellHeader } from './spellEntries';
import { readSpellFields } from './spellFields';
import type { SpellChange } from './spellEffects';
import { readSpellMechanics } from './spellMechanics';
import { teamEntries } from './teamEntries';
import type { DraftEntry, DraftNote, DraftSpell, Line, OutlineEntry, PdfBook, Reread, SpellDraft } from './types';
import { unknownShare } from './vocabulary';

const CLASSES = new Set([
  'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk',
  'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
]);

/** A description with more than this share of unknown words is doubted. */
const UNKNOWN_SHARE = 0.05;

export function draftSpells(
  book: PdfBook, knownWords: Set<string>, seen: Map<number, Line[]> = new Map(),
  rereads: Map<string, Reread> = new Map(),
): SpellDraft {
  const lines = bookLines(book.pages);
  const script = readSpells(lines, book, knownWords);
  const words = nameWords(book, lines, knownWords);
  script.spells.forEach((draft) => {
    draft.notes.push(...nameNotes({ name: draft.spell.name, field: 'name', page: draft.page }, { words, settled: [] }));
    draft.status = grade(draft.notes);
  });
  const model = readSpells(mend(inPageOrder(seen)), book, knownWords);
  const teamed = teamEntries(script.spells.map(asEntry), model.spells.map(asEntry),
    { knownWords, scanned: book.scanned === true });
  return {
    spells: teamed.map(({ entry, ...rest }) =>
      readAgain({ spell: withOwnEffects(entry), ...rest }, book, knownWords, rereads)),
    missed: script.missed.filter((entry) => !teamed.some((read) => isMarkedBy(read, entry))),
  };
}

/** The spell read on its own, where the other readers bear that reading out. */
function readAgain(
  draft: DraftSpell, book: PdfBook, knownWords: Set<string>, rereads: Map<string, Reread>,
): DraftSpell {
  const answer = rereads.get(draft.spell.key);
  if (!answer || !isConfirmed(answer.read, { witnesses: answer.witnesses, text: draft.text ?? '' }, knownWords)) {
    return draft;
  }
  const read = readSpells(mend(readingLines(answer.read, draft.page)), book, knownWords).spells;
  return confirmedSpell(draft, read.map((one) => ({ ...one, spell: withOwnEffects(one.spell) })));
}

/** An effect is named for its spell, whichever reading each came from. */
function withOwnEffects(spell: DraftSpell['spell']): DraftSpell['spell'] {
  if (!spell.effects) {
    return spell;
  }
  return { ...spell, effects: spell.effects.map((effect) => ({ ...effect, key: `${spell.key}-effect`, name: spell.name })) };
}

/** A bookmark may add "(R)" for a ritual, or misspell the name. */
function isMarkedBy(read: DraftEntry<PackSpell>, { title, page }: OutlineEntry): boolean {
  const marked = slugLetters(title.replace(/\s*\(R\)$/, ''));
  return Math.abs(read.page - page) <= 1 && letterDistance(slugLetters(read.entry.name), marked) <= 1;
}

function asEntry({ spell, ...rest }: DraftSpell): DraftEntry<PackSpell> {
  return { entry: spell, ...rest };
}

function readSpells(lines: Line[], book: PdfBook, knownWords: Set<string>): SpellDraft {
  const { blocks, missed } = findSpells(lines, book.outline);
  const spells = blocks.map((block) => draftSpell(block, knownWords));
  numberRepeatedKeys(spells);
  spells.forEach((draft) => {
    draft.status = grade(draft.notes);
  });
  return { spells, missed };
}

/** The status is set once every note is in. */
function draftSpell(block: SpellBlock, knownWords: Set<string>): DraftSpell {
  const fields = readSpellFields(block.body);
  const mechanics = readSpellMechanics(fields.values.description ?? '', block.header.level);
  const classes = readClasses(block.header);
  return {
    spell: {
      key: spellKey(block.name),
      name: block.name,
      spellLevel: block.header.level,
      school: block.header.school,
      ...classes.values,
      ...fields.values,
      ...mechanics.values,
      ritual: block.header.ritual || fields.values.ritual === true,
      ...ownEffects(spellKey(block.name), block.name, mechanics.effect),
    },
    page: block.page,
    boxes: block.boxes,
    text: block.text,
    status: 'good',
    notes: [
      ...block.notes, ...olderLayout(block.header), ...classes.notes, ...fields.notes, ...mechanics.notes,
      ...unknownWords(fields.values.description ?? '', knownWords),
    ],
  };
}

function ownEffects(key: string, name: string, change: SpellChange | null): { effects?: PackEffect[] } {
  if (change === null) {
    return {};
  }
  return { effects: [{ key: `${key}-effect`, name, ...change }] };
}

function unknownWords(description: string, knownWords: Set<string>): DraftNote[] {
  const share = unknownShare(description, knownWords);
  if (share <= UNKNOWN_SHARE) {
    return [];
  }
  return [{ kind: 'unknown-words', field: 'description', detail: `${Math.round(share * 100)}%` }];
}

function spellKey(name: string): string {
  return name.toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

/** By letters alone, since a page may break a name with a hyphen or a space. */
function classSlug(name: string): string {
  return name.toLowerCase().replace(/\P{L}/gu, '');
}

function readClasses(header: SpellHeader): { values: { classes?: string[] }; notes: DraftNote[] } {
  const known = header.classes.filter((name) => CLASSES.has(classSlug(name)));
  const unknown = header.classes.filter((name) => !CLASSES.has(classSlug(name)));
  const values: { classes?: string[] } = {};
  if (known.length > 0) {
    values.classes = known.map((name) => `srd-5.2.1/${classSlug(name)}`);
  }
  return { values, notes: unknown.map((name) => ({ kind: 'unknown-class', field: 'classes', detail: name })) };
}

function olderLayout(header: SpellHeader): DraftNote[] {
  if (!header.older) {
    return [];
  }
  return [{ kind: 'older-layout', field: 'spellLevel' }];
}

function numberRepeatedKeys(spells: DraftSpell[]): void {
  const seen = new Map<string, number>();
  for (const { spell, notes } of spells) {
    const count = (seen.get(spell.key) ?? 0) + 1;
    seen.set(spell.key, count);
    if (count > 1) {
      spell.key = `${spell.key}-${count}`;
      spell.effects?.forEach((effect) => {
        effect.key = `${spell.key}-effect`;
      });
      notes.push({ kind: 'duplicate-key', field: 'key' });
    }
  }
}
