import type { PackFeature, PackSpecies, SpeciesSize } from '../models/ContentPack';
import { bookLines, headingName } from './bookLines';
import { grade } from './grade';
import { slug, squeeze, toParagraphs } from './prose';
import { sectionEntries, type NamedEntry } from './sections';
import type { DraftEntry, DraftNote, Line, OutlineEntry, PdfBook } from './types';

/** "Darkvision (60 ft.). You have…": a trait opens an indented line. */
const WORD = "(?:\\p{Lu}[\\p{L}’'-]*|of|the|and)";
const TRAIT = new RegExp(`^(\\p{Lu}[\\p{L}’'-]*(?: ${WORD})*(?: \\([^)]*\\))?)\\.\\s+`, 'u');
/** Traits that hand out one of several variants, which are not read. */
const VARIANTS = /ancestry|lineage|legacy/i;

export function draftSpecies(book: PdfBook, lines = bookLines(book.pages)): DraftEntry<PackSpecies>[] {
  const entries = sectionEntries(lines, /^speciesdescriptions$/,
    ({ body }) => body.some((line) => /^creaturetype:/.test(squeeze(line.text))));
  return entries.map((entry) => draftOne(entry, book.outline));
}

function draftOne({ name, body }: NamedEntry, outline: OutlineEntry[]): DraftEntry<PackSpecies> {
  const written = headingName(name, outline).replace(/ traits$/i, '');
  const key = slug(written);
  const header = body.map((line) => line.text);
  const size = /^Size:\s*(Small|Medium)/.exec(header.find((text) => text.startsWith('Size:')) ?? '')?.[1];
  const speed = /^Speed:\s*(\d+)/.exec(header.find((text) => text.startsWith('Speed:')) ?? '')?.[1];
  const features = traits(body).map((trait) => feature(key, trait));
  const notes: DraftNote[] = [];
  if (!size) {
    notes.push({ kind: 'not-found', field: 'size' });
  }
  if (!speed) {
    notes.push({ kind: 'not-found', field: 'speed' });
  }
  if (features.length === 0) {
    notes.push({ kind: 'not-found', field: 'features' });
  }
  if (features.some((one) => VARIANTS.test(one.name))) {
    notes.push({ kind: 'unread-text', field: 'variants' });
  }
  return {
    entry: {
      key,
      name: written,
      ...(size && { size: size.toLowerCase() as SpeciesSize }),
      ...(speed && { speed: Number(speed) }),
      features,
    },
    page: name.page,
    status: grade(notes),
    notes,
  };
}

/** Each trait's lines, the first holding its name. */
function traits(body: Line[]): Line[][] {
  const found: Line[][] = [];
  for (const line of body) {
    if (line.indent && TRAIT.test(line.text) && !/^(creaturetype|size|speed):/.test(squeeze(line.text))) {
      found.push([line]);
    } else {
      found.at(-1)?.push(line);
    }
  }
  const last = found.pop();
  if (last) {
    found.push(beforeHeading(last));
  }
  return found;
}

/** The next species opens with its name and its story, which are no part of
 *  the last trait above them. */
function beforeHeading(trait: Line[]): Line[] {
  const end = trait.findIndex((line) => /^\P{Ll}{3,}$/u.test(line.text) && /\p{Lu}{2}/u.test(line.text));
  if (end === -1) {
    return trait;
  }
  return trait.slice(0, end);
}

function feature(owner: string, [first, ...rest]: Line[]): PackFeature {
  const [matched, name] = TRAIT.exec(first!.text)!;
  const lines = [{ ...first!, text: first!.text.slice(matched.length), indent: false }, ...rest];
  return { key: `${owner}-${slug(name!)}`, name: name!, level: null, description: toParagraphs(lines, /^•/) };
}
