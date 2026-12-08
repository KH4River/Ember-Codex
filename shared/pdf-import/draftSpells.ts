import type { PackEffect } from '../models/ContentPack';
import { assembleLines } from './lines';
import { findSpells, type SpellBlock, type SpellHeader } from './spellEntries';
import { readSpellFields } from './spellFields';
import type { SpellChange } from './spellEffects';
import { readSpellMechanics } from './spellMechanics';
import type { DraftNote, DraftSpell, EntryStatus, PdfBook, SpellDraft } from './types';
import { wordsOf } from './vocabulary';

const CLASSES = new Set([
  'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk',
  'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
]);

/** A description with more than this share of unknown words is doubted. */
const UNKNOWN_SHARE = 0.05;

export function draftSpells(book: PdfBook, knownWords: Set<string>): SpellDraft {
  const { blocks, missed } = findSpells(book.pages.flatMap(assembleLines), book.outline);
  const spells = blocks.map((block) => draftSpell(block, knownWords));
  numberRepeatedKeys(spells);
  spells.forEach((draft) => {
    draft.status = gradeNotes(draft.notes);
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
  const words = wordsOf(description);
  const share = words.filter((word) => !knownWords.has(word)).length / Math.max(1, words.length);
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

/** A repair lands on an accepted form, so it is recorded but leaves no doubt. */
function gradeNotes(notes: DraftNote[]): EntryStatus {
  if (notes.some((note) => note.kind === 'not-found')) {
    return 'missing';
  }
  if (notes.some((note) => note.kind !== 'ocr-corrected')) {
    return 'check';
  }
  return 'good';
}
