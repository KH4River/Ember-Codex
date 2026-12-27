import { joinLines, letterDistance, slugLetters, squeeze } from './prose';
import type { Line } from './types';

export interface SpellRow { level: number; spells: string[] }
/** The spells a subclass always has prepared, by class level. */
export interface SpellTable { name: string; rows: SpellRow[]; unknown: string[] }

/** "Cleric Level | Prepared Spells", under the table's caption. A narrow
 *  column wraps its first cell, so "Level" may come before or after the rest. */
const HEADER = /^\p{L}+(level&?(prepared|circle)?spells|(prepared|circle)?spellslevel)$/u;
/** A row opens with its level, past any mark a scan set before it. */
const ROW = /^\P{L}{0,4}?\b(\d{1,2})\b\s*(.*)$/u;
const MAX_LEVEL = 20;
/** A row's spells wrap onto this many more lines at most. */
const MAX_WRAPS = 4;
/** One letter in this many may be misread. */
const LETTERS_PER_MISREAD = 6;

export function isSpellTable(lines: Line[], caption: number): boolean {
  return headerLines(lines, caption) !== undefined;
}

/** How many lines under a caption the header takes, if one stands there. */
function headerLines(lines: Line[], caption: number): number | undefined {
  const [first = '', second = ''] = lines.slice(caption + 1, caption + 3).map((line) => squeeze(line.text));
  if (HEADER.test(first)) {
    return 1;
  }
  if (second.startsWith('level') && HEADER.test(first + second)) {
    return 2;
  }
  return undefined;
}

/** The spell tables among `lines`, and the text left without them. */
export function spellTables(lines: Line[], known: string[]): { text: Line[]; tables: SpellTable[] } {
  const text: Line[] = [];
  const tables: SpellTable[] = [];
  for (let index = 0; index < lines.length; index++) {
    const header = headerLines(lines, index);
    if (!header) {
      text.push(lines[index]!);
      continue;
    }
    const { rows, unknown, end } = readRows(lines, index + 1 + header, known);
    tables.push({ name: lines[index]!.text, rows, unknown });
    index = end - 1;
  }
  return { text, tables };
}

function readRows(lines: Line[], start: number, known: string[]): { rows: SpellRow[]; unknown: string[]; end: number } {
  const rows: SpellRow[] = [];
  const unknown: string[] = [];
  let end = start;
  while (end < lines.length) {
    const [, level, first] = ROW.exec(lines[end]!.text) ?? [];
    if (!level || Number(level) <= (rows.at(-1)?.level ?? 0) || Number(level) > MAX_LEVEL) {
      break;
    }
    const wraps = wrappedLines(lines, end, first!, known);
    const names = split(joinLines([{ ...lines[end]!, text: first! }, ...lines.slice(end + 1, end + 1 + wraps)]));
    const spells = names.map((name) => knownSpell(name, known));
    rows.push({ level: Number(level), spells: spells.filter((name) => name !== undefined) });
    unknown.push(...names.filter((_, i) => spells[i] === undefined));
    end += 1 + wraps;
  }
  return { rows, unknown, end };
}

/** How many lines after a row's first go on with it: the most that leave only
 *  names of spells, or else as many as it takes for the last to be one. */
function wrappedLines(lines: Line[], row: number, first: string, known: string[]): number {
  let whole: number | undefined;
  let ended: number | undefined;
  for (let wraps = 0; wraps <= MAX_WRAPS; wraps++) {
    const more = lines.slice(row + 1, row + 1 + wraps);
    if (more.length < wraps || (wraps > 0 && (ROW.test(more.at(-1)!.text) || isSpellTable(lines, row + wraps)))) {
      break;
    }
    const written = joinLines([{ ...lines[row]!, text: first }, ...more]);
    const found = split(written).map((name) => knownSpell(name, known) !== undefined);
    if (/,\s*$/.test(written) || !found.at(-1)) {
      continue;
    }
    ended ??= wraps;
    if (found.every(Boolean)) {
      whole = wraps;
    }
  }
  return whole ?? ended ?? 0;
}

function split(written: string): string[] {
  return written.split(',').map((name) => name.trim()).filter(Boolean);
}

function knownSpell(written: string, known: string[]): string | undefined {
  const letters = slugLetters(written);
  const exact = known.find((name) => slugLetters(name) === letters);
  if (exact) {
    return exact;
  }
  const off = Math.floor(letters.length / LETTERS_PER_MISREAD);
  const near = known.filter((name) => letterDistance(slugLetters(name), letters) <= off);
  if (near.length !== 1) {
    return undefined;
  }
  return near[0];
}
