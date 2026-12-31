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

/** The line that opens the traits, which says nothing of the species. */
const LEAD_IN = /^(?:asan?[\p{L}-]+,)?youhavethesespecialtraits\.$/u;

/** `span` is how many pages past its name a species may run, for a reading
 *  whose next chapter has no heading to end it. */
export function draftSpecies(book: PdfBook, lines = bookLines(book.pages), span = Infinity): DraftEntry<PackSpecies>[] {
  const entries = sectionEntries(lines, /^speciesdescriptions$/,
    ({ body }) => body.some((line) => /^creaturetype:/.test(squeeze(line.text))));
  return entries.map(({ name, body }) =>
    draftOne({ name, body: body.filter((line) => line.page <= name.page + span) }, book.outline));
}

function draftOne({ name, body }: NamedEntry, outline: OutlineEntry[]): DraftEntry<PackSpecies> {
  const written = headingName(name, outline).replace(/ traits$/i, '');
  const key = slug(written);
  const header = body.map((line) => line.text);
  const sizes = sizesOffered(header);
  const size = sizes[0];
  const speedLine = header.find((text) => text.startsWith('Speed:')) ?? '';
  const speed = /^Speed:\s*(\d+)/.exec(speedLine)?.[1];
  const features = traits(body).map((trait) => feature(key, trait));
  const notes: DraftNote[] = [];
  if (!size) {
    notes.push({ kind: 'not-found', field: 'size' });
  }
  if (!speed) {
    notes.push({ kind: 'not-found', field: 'speed' });
  }
  if (speed && !/^Speed:\s*\d+\s*(feet)?\.?$/i.test(speedLine)) {
    notes.push({ kind: 'unread-text', field: 'speed' });
  }
  const lead = squeeze(beforeTraits(body).map((line) => line.text).join(' '));
  if (lead && !LEAD_IN.test(lead)) {
    notes.push({ kind: 'unread-text', field: 'features' });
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
      ...(size && { size }),
      ...(speed && { speed: Number(speed) }),
      features: [...sizePick(key, sizes), ...features],
    },
    page: name.page,
    status: grade(notes),
    notes,
  };
}

/** The sizes the header names, which a book may wrap over its lines. */
function sizesOffered(header: string[]): SpeciesSize[] {
  const start = header.findIndex((text) => text.startsWith('Size:'));
  if (start === -1) {
    return [];
  }
  const end = header.findIndex((text, i) => i > start && text.startsWith('Speed:'));
  const written = header.slice(start, Math.max(end, start + 1)).join(' ');
  return (['medium', 'small'] as const).filter((size) => new RegExp(`\\b${size}\\b`, 'i').test(written));
}

function sizePick(owner: string, sizes: SpeciesSize[]): PackFeature[] {
  if (sizes.length < 2) {
    return [];
  }
  const options = sizes.map((size) => {
    const name = size.replace(/^./, (first) => first.toUpperCase());
    return { key: `${owner}-size-${size}`, name, description: `You are a ${name} creature.`, level: null };
  });
  const choice = { key: 'size', kind: 'feature_option', choose: 1, options: options.map(({ key }) => ({ feature: key })) };
  return [{
    key: `${owner}-size`, name: 'Size', level: null, description: 'Choose Medium or Small when you select this species.',
    choices: [choice], options,
  }];
}

/** What stands between the header and the first trait, which nothing reads. */
function beforeTraits(body: Line[]): Line[] {
  const speed = body.findIndex((line) => line.text.startsWith('Speed:'));
  const first = body.findIndex(opensTrait);
  if (speed === -1 || first === -1) {
    return [];
  }
  return body.slice(speed + 1, first);
}

function opensTrait(line: Line): boolean {
  return line.indent && TRAIT.test(line.text) && !/^(creaturetype|size|speed):/.test(squeeze(line.text));
}

/** Each trait's lines, the first holding its name. */
function traits(body: Line[]): Line[][] {
  const found: Line[][] = [];
  for (const line of body) {
    if (opensTrait(line)) {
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
