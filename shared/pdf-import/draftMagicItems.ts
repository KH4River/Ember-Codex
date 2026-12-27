import type { PackItem } from '../models/ContentPack';
import { bookLines } from './bookLines';
import { nameOf } from './draftFeats';
import { grade } from './grade';
import { slug, squeeze, toParagraphs } from './prose';
import { headedEntries, type HeadedEntry } from './sections';
import type { DraftEntry, DraftNote, PdfBook } from './types';

/** "Wondrous Item, Rare (Requires Attunement)", without spaces. */
const RARITY =
  /^(armor|potion|ring|rod|scroll|staff|wand|weapon|wondrousitem)(\([^)]*\))?,(common|uncommon|rare|veryrare|legendary|artifact|rarity)/;

export function draftMagicItems(book: PdfBook, lines = bookLines(book.pages)): DraftEntry<PackItem>[] {
  return headedEntries(lines, RARITY).map(draftOne);
}

function draftOne({ name: line, header, body }: HeadedEntry): DraftEntry<PackItem> {
  const name = nameOf(line.text);
  const text = toParagraphs(body, /^•/);
  const notes: DraftNote[] = [];
  if (!text) {
    notes.push({ kind: 'not-found', field: 'description' });
  }
  return {
    entry: {
      key: slug(name),
      name,
      weight: 0,
      costCp: 0,
      description: `${header}\n\n${text}`,
      requiresAttunement: /requiresattunement/.test(squeeze(header)),
      isMagicalItem: true,
    },
    page: line.page,
    status: grade(notes),
    notes,
  };
}
