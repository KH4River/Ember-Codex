import type { Line } from './types';

/** Rejoins a word split by a hyphen at the end of a line. */
export function joinLines(lines: Line[]): string {
  let text = '';
  for (const line of lines) {
    if (/\p{L}-$/u.test(text)) {
      text = text.slice(0, -1) + line.text;
    } else if (text) {
      text += ` ${line.text}`;
    } else {
      text = line.text;
    }
  }
  return text;
}

/** A paragraph starts at an indented line, or one that opens with `opens`. */
export function toParagraphs(lines: Line[], opens: RegExp): string {
  const paragraphs: Line[][] = [];
  for (const line of lines) {
    if (paragraphs.length === 0 || line.indent || opens.test(line.text)) {
      paragraphs.push([line]);
    } else {
      paragraphs.at(-1)?.push(line);
    }
  }
  return paragraphs.map(joinLines).join('\n\n');
}

/** A heading as a book may set it, with spaces inside its words. */
export function squeeze(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase();
}

/** The size most of the letters are set in. */
export function bodySize(lines: Line[]): number {
  const letters = new Map<number, number>();
  for (const { size, text } of lines) {
    letters.set(size, (letters.get(size) ?? 0) + text.length);
  }
  return [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** A name by its letters alone, to compare spellings. */
export function slugLetters(name: string): string {
  return name.toLowerCase().replace(/\P{L}/gu, '');
}

export function slug(name: string): string {
  return name.toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

export function titleCase(name: string): string {
  return name.toLowerCase().split(' ').map((word, index) => {
    if (index > 0 && SMALL_WORDS.has(word)) {
      return word;
    }
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
}

/** Letters to add, remove or change to turn one name into the other. */
export function letterDistance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i++) {
    const current = [i];
    for (let j = 1; j <= to.length; j++) {
      const change = Number(from[i - 1] !== to[j - 1]);
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + change);
    }
    previous = current;
  }
  return previous[to.length]!;
}
