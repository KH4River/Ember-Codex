import { isCapitalsHeading } from './bookLines';
import { bodySize, squeeze } from './prose';
import type { Line } from './types';

/** The headings that follow a list of options in the books. */
const NEXT_SECTION = /spelllist|subclass|^level\d|descriptions$/;

export interface NamedEntry { name: Line; body: Line[] }

/** The named entries under the heading `opens` matches. A name stands out from
 *  the text, and a heading as large as the section's ends them. A heading
 *  `isEntry` rejects is a caption, and stays in the entry it falls in. */
export function sectionEntries(
  lines: Line[], opens: RegExp, isEntry: (entry: NamedEntry) => boolean = () => true,
): NamedEntry[] {
  const text = bodySize(lines);
  const stands = (line: Line) => line.size > text + 0.5 || isCapitalsHeading(line);
  const start = lines.findIndex((line) => stands(line) && opens.test(squeeze(line.text)));
  if (start === -1) {
    return [];
  }
  const headings: NamedEntry[] = [];
  for (const line of lines.slice(start + 1)) {
    if (closes(line, lines[start]!.size, text)) {
      break;
    }
    if (line.size >= text + 1.5 || isCapitalsHeading(line)) {
      headings.push({ name: line, body: [] });
    } else {
      headings.at(-1)?.body.push(line);
    }
  }
  return withCaptions(headings, isEntry);
}

/** What follows a section: a heading clearly its size, or one naming the next. */
function closes(line: Line, section: number, text: number): boolean {
  if (!isCapitalsHeading(line) && line.size <= text + 2) {
    return false;
  }
  return line.size >= section || (line.size >= section - 0.8 && NEXT_SECTION.test(squeeze(line.text)));
}

function withCaptions(headings: NamedEntry[], isEntry: (entry: NamedEntry) => boolean): NamedEntry[] {
  const entries: NamedEntry[] = [];
  for (const heading of headings) {
    if (isEntry(heading)) {
      entries.push(heading);
    } else {
      entries.at(-1)?.body.push(heading.name, ...heading.body);
    }
  }
  return entries;
}

export interface HeadedEntry extends NamedEntry { header: string }

/** Entries told apart by the line under each name, such as a category or a
 *  rarity. A header may wrap until its bracket closes. */
export function headedEntries(lines: Line[], header: RegExp): HeadedEntry[] {
  const found = lines.flatMap((line, index) => {
    if (index === 0 || !header.test(squeeze(line.text))) {
      return [];
    }
    let written = line.text;
    let body = index + 1;
    while (written.includes('(') && !written.includes(')') && body < lines.length) {
      written += ` ${lines[body]!.text}`;
      body++;
    }
    return [{ name: index - 1, body, header: written }];
  });
  const text = bodySize(lines);
  return found.map((entry, i) => {
    const name = lines[entry.name]!;
    const rest = lines.slice(entry.body, found[i + 1]?.name ?? lines.length);
    const end = rest.findIndex((line) => name.size > text && line.size >= name.size);
    if (end === -1) {
      return { name, header: entry.header, body: rest };
    }
    return { name, header: entry.header, body: rest.slice(0, end) };
  });
}
