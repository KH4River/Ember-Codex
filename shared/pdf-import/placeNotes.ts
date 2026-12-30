import type { Drafted } from './draftAll';
import { plainText } from './featureUses';
import type { Box, DraftNote, Line } from './types';

/** A line's own text, squeezed, and where it starts in the joined text. */
interface Placed { line: Line; from: number; text: string }

/** Each note about a sentence with where that sentence stands, so the check
 *  screen can point at it. One that cannot be found is left as it is. */
export function placeNotes<T extends Drafted>(drafted: T, lines: Line[]): T {
  const near = join(lines.filter(({ page }) => page === drafted.page || page === drafted.page + 1));
  const heading = Math.max(0, near.all.indexOf(squeezed(drafted.entry.name)));
  return { ...drafted, notes: drafted.notes.map((note) => placed(note, near, heading)) };
}

function squeezed(text: string): string {
  return plainText({ description: text });
}

/** A hyphen that breaks a word at a line's end goes with the break. */
function join(lines: Line[]): { all: string; parts: Placed[] } {
  let all = '';
  const parts = lines.map((line) => {
    const text = squeezed(line.text.replace(/[-­]$/, ''));
    const part = { line, from: all.length, text };
    all += text;
    return part;
  });
  return { all, parts };
}

function placed(note: DraftNote, { all, parts }: { all: string; parts: Placed[] }, heading: number): DraftNote {
  if (!note.sentence) {
    return note;
  }
  const sentence = squeezed(note.sentence);
  let at = all.indexOf(sentence, heading);
  if (at === -1) {
    at = all.indexOf(sentence);
  }
  if (at === -1) {
    return note;
  }
  const over = parts.filter(({ from, text }) => from < at + sentence.length && from + text.length > at)
    .map(({ line }) => line);
  const box = around(over);
  if (!box) {
    return note;
  }
  return { ...note, page: over[0]!.page, box };
}

/** The lines of the first column the sentence stands in. */
function around([first, ...rest]: Line[]): Box | undefined {
  if (!first?.box) {
    return undefined;
  }
  const start = first.box;
  const boxes = [start, ...rest.flatMap(({ page, box }) =>
    (box && page === first.page && box.x < start.x + start.width && start.x < box.x + box.width ? [box] : []))];
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x, y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}
