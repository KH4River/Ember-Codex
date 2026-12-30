import type { SpellSchool } from '../models/ContentPack';
import { letterDistance } from './prose';
import { entryBoxes } from './entryBox';
import type { DraftNote, EntryBox, Line, OutlineEntry } from './types';

export interface SpellHeader {
  level: number; school: SpellSchool; classes: string[]; ritual: boolean; older: boolean;
  /** A bracket a book adds between the school and the class list. */
  tag?: string;
  /** What had to be guessed of a header the scan garbled. */
  notes?: DraftNote[];
}
export interface SpellBlock {
  name: string; page: number; header: SpellHeader; body: Line[]; notes: DraftNote[];
  boxes: EntryBox[];
  /** Its lines as the page's text holds them. */
  text: string;
}

const SCHOOLS = [
  'abjuration', 'conjuration', 'divination', 'enchantment',
  'evocation', 'illusion', 'necromancy', 'transmutation',
] as const satisfies readonly SpellSchool[];
const SCHOOL = `(?<school>${SCHOOLS.join('|')})`;
const CLASS_LIST = '(?:\\((?<tag>[^()]*)\\)\\s*)?\\((?<classes>.*)\\)';

/** Matched with the spaces before the bracket removed, since a scan loses and
 *  adds them. The older layouts come first: their `(ritual)` would otherwise
 *  read as a class list. */
const HEADERS = [
  { older: true, pattern: new RegExp(`^(?<level>\\d)(?:st|nd|rd|th)-level${SCHOOL}(?<ritual>\\(ritual\\))?$`, 'i') },
  { older: true, pattern: new RegExp(`^${SCHOOL}cantrip(?<ritual>\\(ritual\\))?$`, 'i') },
  { older: false, pattern: new RegExp(`^level(?<level>\\d)${SCHOOL}${CLASS_LIST}$`, 'i') },
  { older: false, pattern: new RegExp(`^${SCHOOL}cantrip${CLASS_LIST}$`, 'i') },
];

const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', 'without',
]);

const WRAPPED_HEADER_LINES = 4;

const GARBLED_HEADER = /^\W*(?:level\s*(?<level>\S)(?<school>[^(]+)|cantrip(?<after>[^(]+)|(?<before>[^(]+?)cantrip)\s*\((?<classes>.*)\)/i;
/** The letters a scan takes a level's 1 for. */
const ONES = new Set(['1', 'i', 'l', '|']);
/** A school this many letters out is still that school. */
const GARBLED_LETTERS = 2;

/** Line indexes of where the name, the header and the body each start. */
interface FoundSpell { nameStart: number; headerStart: number; bodyStart: number; header: SpellHeader }

export function findSpells(lines: Line[], outline: OutlineEntry[]):
  { blocks: SpellBlock[]; missed: OutlineEntry[] } {
  const found = findHeaders(lines, outline);
  const matched = new Set<OutlineEntry>();
  const blocks = found.map((spell, index) => {
    const end = found[index + 1]?.nameStart ?? lines.length;
    const block = toBlock(lines.slice(spell.nameStart, end), spell, outline, matched);
    const own = lines.slice(spell.nameStart, end).filter((line) => line.page <= block.page + 1);
    return { ...block, boxes: entryBoxes(own, lines[end]), text: own.map((line) => line.text).join('\n') };
  });
  return { blocks, missed: missedEntries(outline, matched, blocks) };
}

function findHeaders(lines: Line[], outline: OutlineEntry[]): FoundSpell[] {
  const found: FoundSpell[] = [];
  lines.forEach((_, index) => {
    const { text, next } = joinBrackets(lines, index);
    const header = readHeader(text) ?? readGarbledHeader(text, lines[next]);
    if (header && index > 0) {
      found.push({ nameStart: nameStart(lines, index, outline), headerStart: index, bodyStart: next, header });
    }
  });
  return found;
}

/** A class list may wrap: take lines until the bracket closes. Few do, and a
 *  scan's lost bracket must not take the rest of the book. */
function joinBrackets(lines: Line[], index: number): { text: string; next: number } {
  let text = lines[index]?.text ?? '';
  let next = index + 1;
  while (isOpen(text) && next < lines.length && next - index < WRAPPED_HEADER_LINES) {
    text += ` ${lines[next]?.text}`;
    next++;
  }
  return { text, next };
}

function isOpen(text: string): boolean {
  return text.split('(').length > text.split(')').length;
}

function readHeader(text: string): SpellHeader | null {
  const squeezed = text.replace(/^[^(]*/, (beforeBracket) => beforeBracket.replace(/\s/g, ''));
  for (const { older, pattern } of HEADERS) {
    const groups = pattern.exec(squeezed)?.groups;
    if (groups) {
      const header: SpellHeader = {
        level: Number(groups['level'] ?? 0),
        school: groups['school']?.toLowerCase() as SpellSchool,
        classes: (groups['classes'] ?? '').split(',').map((name) => name.trim()).filter(Boolean),
        ritual: groups['ritual'] !== undefined,
        older,
      };
      if (groups['tag']) {
        header.tag = groups['tag'];
      }
      return header;
    }
  }
  return null;
}

/** A scan may spell a header past matching. The casting time under it still
 *  says a spell starts there, and without it the spell before would run on. */
function readGarbledHeader(text: string, under: Line | undefined): SpellHeader | null {
  const groups = GARBLED_HEADER.exec(text)?.groups;
  if (!groups || !/^castingtime/i.test(under?.text.replace(/\s/g, '') ?? '')) {
    return null;
  }
  const written = letters(groups['school'] ?? groups['after'] ?? groups['before']!);
  const school = SCHOOLS.find((one) => letterDistance(one, written) <= GARBLED_LETTERS);
  if (!school) {
    return null;
  }
  const notes: DraftNote[] = [{ kind: 'ocr-corrected', field: 'school' }];
  let level = 0;
  const digit = groups['level']?.toLowerCase();
  if (digit !== undefined) {
    level = Number(digit);
    if (!/\d/.test(digit)) {
      level = 1;
      if (!ONES.has(digit)) {
        notes.push({ kind: 'unexpected-value', field: 'spellLevel' });
      }
    }
  }
  const classes = groups['classes']!.split(',').map((name) => name.trim()).filter(Boolean);
  return { level, school, classes, ritual: false, older: false, notes };
}

/** Two capital lines are one name, unless the outline names only the second. */
function nameStart(lines: Line[], header: number, outline: OutlineEntry[]): number {
  const last = lines[header - 1];
  const before = lines[header - 2];
  if (!last || !before || !isCapitals(last.text) || !isCapitals(before.text)) {
    return header - 1;
  }
  if (isBookmarked(last.text, last.page, outline)
    && !isBookmarked(`${before.text} ${last.text}`, before.page, outline)) {
    return header - 1;
  }
  return header - 2;
}

function isBookmarked(name: string, page: number, outline: OutlineEntry[]): boolean {
  return outline.some((entry) => entry.page === page && letters(outlineName(entry)) === letters(name));
}

function isCapitals(text: string): boolean {
  return /\p{Lu}/u.test(text) && text === text.toUpperCase();
}

/** `lines` runs from this spell's name to the next one's. */
function toBlock(
  lines: Line[], spell: FoundSpell, outline: OutlineEntry[], matched: Set<OutlineEntry>,
): Omit<SpellBlock, 'boxes' | 'text'> {
  const nameLines = lines.slice(0, spell.headerStart - spell.nameStart);
  const page = nameLines[0]?.page ?? 0;
  const parsed = nameLines.map((line) => line.text).join(' ');
  const { name, notes } = settleName(parsed, outline.filter((entry) => entry.page === page), matched);
  const rest = lines.slice(spell.bodyStart - spell.nameStart);
  const body = rest.filter((line) => line.page <= page + 1);
  notes.push(...spell.header.notes ?? []);
  if (spell.header.tag) {
    notes.push({ kind: 'unread-text', field: 'school', detail: spell.header.tag });
  }
  if (body.length < rest.length) {
    notes.push({ kind: 'cut-short', field: 'description' });
  }
  return { name, page, header: spell.header, body, notes };
}

/** The outline's spelling is taken only when it has the same letters. A near
 *  miss is reported and the parsed name stays. */
function settleName(
  parsed: string, samePage: OutlineEntry[], matched: Set<OutlineEntry>,
): { name: string; notes: DraftNote[] } {
  const same = samePage.find((entry) => letters(outlineName(entry)) === letters(parsed));
  if (same) {
    matched.add(same);
    return { name: outlineName(same), notes: [] };
  }
  const notes: DraftNote[] = [];
  const near = samePage.find((entry) => letterDistance(letters(outlineName(entry)), letters(parsed)) <= 2);
  if (near) {
    notes.push({ kind: 'name-differs-from-outline', field: 'name', detail: outlineName(near) });
  }
  return { name: titleCase(parsed), notes };
}

function outlineName(entry: OutlineEntry): string {
  return entry.title.replace(/ \(R\)$/, '');
}

function letters(name: string): string {
  return name.toLowerCase().replace(/\P{L}/gu, '');
}

function titleCase(name: string): string {
  if (!isCapitals(name)) {
    return name;
  }
  return name.toLowerCase().split(' ').map((word, index) => {
    if (index > 0 && SMALL_WORDS.has(word)) {
      return word;
    }
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
}

/** Bookmarks that sit among the spells, at a spell's depth, and led to none. */
function missedEntries(
  outline: OutlineEntry[], matched: Set<OutlineEntry>, blocks: SpellBlock[],
): OutlineEntry[] {
  const depths = new Set([...matched].map((entry) => entry.depth));
  const first = blocks[0]?.page ?? 0;
  const last = blocks.at(-1)?.page ?? 0;
  return outline.filter((entry) =>
    !matched.has(entry) && depths.has(entry.depth) && entry.page >= first && entry.page <= last);
}
