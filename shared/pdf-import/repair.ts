import { wordsOf } from './vocabulary';
import type { Line } from './types';

/** How often a book's words appear, the dictionary its own scan is read by. */
export function wordCounts(lines: Line[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { text } of lines) {
    for (const word of wordsOf(text)) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return counts;
}

/** A word seen this often is one the book really uses. */
const KNOWN = 3;
const SHORT = new Set(['a', 'i', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'if', 'in', 'is', 'it', 'me',
  'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we']);
const MOST_PIECES = 4;

export function repairLine(text: string, words: Map<string, number>): string {
  return joinPieces(repairDigits(closeApostrophes(text)).split(' '), words).join(' ');
}

/** "TINKER ' S" and "THIEVES ' TOOLS". */
function closeApostrophes(text: string): string {
  return text.replace(/(\p{L}) ?(['’]) ?(s)\b/giu, '$1$2$3').replace(/(s) (['’]) /gi, '$1$2 ');
}

function repairDigits(text: string): string {
  return text
    .replace(/\b[lI1]?[dD][lI1][\dlIO]?\b/g, (die) => die.replace(/[lI]/g, '1').replace(/O/g, '0'))
    .replace(/\b[\dSOlI]*[SOlI\d](?= ?[CSEG]P\b)/g, (sum) => sum.replace(/S/g, '5').replace(/O/g, '0')
      .replace(/[lI]/g, '1'))
    .replace(/\bor \(8\)/g, 'or (B)');
}

/** Joins neighbours that make a known word, when one of them is not a word. */
function joinPieces(pieces: string[], words: Map<string, number>): string[] {
  const joined: string[] = [];
  let at = 0;
  while (at < pieces.length) {
    let length = Math.min(MOST_PIECES, pieces.length - at);
    while (length > 1 && !makesWord(pieces.slice(at, at + length), words)) {
      length--;
    }
    joined.push(pieces.slice(at, at + length).join(''));
    at += length;
  }
  return joined;
}

function makesWord(pieces: string[], words: Map<string, number>): boolean {
  const whole = /^(\p{L}+)[.,:;)!?]?$/u.exec(pieces.join(''));
  const inner = pieces.slice(0, -1).every((piece) => /^\p{L}+$/u.test(piece));
  if (!whole || !inner || (words.get(whole[1]!.toLowerCase()) ?? 0) < KNOWN) {
    return false;
  }
  return pieces.some((piece) => isFragment(piece.toLowerCase().replace(/\P{L}/gu, ''), words));
}

function isFragment(piece: string, words: Map<string, number>): boolean {
  if (piece.length <= 2) {
    return !SHORT.has(piece);
  }
  return (words.get(piece) ?? 0) < KNOWN;
}
