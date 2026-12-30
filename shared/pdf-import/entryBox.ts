import type { EntryBox, Line } from './types';

/** Where the body of a page ends; page numbers stand under it. */
const FOOT = 0.975;
/** The space taken over a name, and left over the next one. */
const ABOVE = 0.01;
/** A carried-on column has only the margin over it, and a scan leans. */
const ABOVE_CARRIED = 0.02;
const BELOW = 0.005;
/** A column's text may reach this far past the middle. */
const MIDDLE_SLACK = 0.02;

/** The parts of the pages an entry stands on, one to a column or page, from its
 *  name down to `next`, the line the following entry starts with. */
export function entryBoxes(lines: Line[], next: Line | undefined): EntryBox[] {
  if (lines.some((line) => !line.box)) {
    return [];
  }
  return columnPieces(lines).map((piece, i) => {
    if (i === 0) {
      return boxOf(piece, ABOVE, next);
    }
    return boxOf(piece, ABOVE_CARRIED, next);
  });
}

/** A line higher than the one before it starts a new column. */
function columnPieces(lines: Line[]): Line[][] {
  const pieces: Line[][] = [];
  for (const line of lines) {
    const last = pieces.at(-1)?.at(-1);
    if (last && line.page === last.page && line.box!.y >= last.box!.y) {
      pieces.at(-1)!.push(line);
    } else {
      pieces.push([line]);
    }
  }
  return pieces;
}

function boxOf(piece: Line[], above: number, next: Line | undefined): EntryBox {
  const { page } = piece[0]!;
  const across = span(piece);
  const top = Math.max(0, piece[0]!.box!.y - above);
  let foot = FOOT;
  const nextBox = next?.box;
  if (nextBox && next.page === page && nextBox.y > piece.at(-1)!.box!.y
    && nextBox.x >= across.x && nextBox.x < across.x + across.width) {
    foot = nextBox.y - BELOW;
  }
  return { page, ...across, y: top, height: foot - top };
}

/** The column the lines stand in, or the page's width where one crosses it. */
function span(piece: Line[]): { x: number; width: number } {
  if (piece.every(({ box }) => box!.x + box!.width <= 0.5 + MIDDLE_SLACK)) {
    return { x: 0, width: 0.5 };
  }
  if (piece.every(({ box }) => box!.x >= 0.5 - MIDDLE_SLACK)) {
    return { x: 0.5, width: 0.5 };
  }
  return { x: 0, width: 1 };
}
