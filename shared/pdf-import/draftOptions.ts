import type { PackInvocation, PackMetamagic } from '../models/ContentPack';
import { bookLines, headingName } from './bookLines';
import { grade } from './grade';
import { slug, squeeze, toParagraphs } from './prose';
import { sectionEntries, type NamedEntry } from './sections';
import type { DraftEntry, DraftNote, Line, PdfBook } from './types';

const PARAGRAPH = /^•/;
/** A prerequisite's last words, alone on a line. */
const WRAPPED = 25;

type Written = NamedEntry & { written: string };

export function draftInvocations(book: PdfBook, lines = bookLines(book.pages)): DraftEntry<PackInvocation>[] {
  const entries = sectionEntries(lines, /^eldritchinvocationoptions$/);
  const named = entries.map((entry) => ({ ...entry, written: headingName(entry.name, book.outline) }));
  const names = named.map(({ written }) => written);
  return named.map((entry) => draftInvocation(entry, names));
}

export function draftMetamagics(book: PdfBook, lines = bookLines(book.pages)): DraftEntry<PackMetamagic>[] {
  const entries = sectionEntries(lines, /^metamagicoptions$/,
    ({ body }) => /^cost:?\d/.test(squeeze(body[0]?.text ?? '')));
  return entries.map((entry) => draftMetamagic({ ...entry, written: headingName(entry.name, book.outline) }));
}

function draftInvocation({ name, body, written }: Written, names: string[]): DraftEntry<PackInvocation> {
  const { prerequisite, rest } = splitPrerequisite(body);
  const description = toParagraphs(rest, PARAGRAPH);
  const notes: DraftNote[] = [];
  if (!description) {
    notes.push({ kind: 'not-found', field: 'description' });
  }
  const level = /level(\d+)\+/.exec(squeeze(prerequisite))?.[1];
  const needed = names.filter((other) => other !== written && squeeze(prerequisite).includes(squeeze(other)));
  if (/cantrip|patron|feature/i.test(prerequisite)) {
    notes.push({ kind: 'unexpected-value', field: 'prerequisite', detail: prerequisite });
  }
  return {
    entry: {
      key: slug(written),
      name: written,
      description,
      ...(level && { minLevel: Number(level) }),
      ...(needed.length > 0 && { invocationPrereqs: needed.map((other) => slug(other)) }),
      ...(/repeatable\./.test(squeeze(description)) && { repeatable: true }),
    },
    page: name.page,
    status: grade(notes),
    notes,
  };
}

function splitPrerequisite(body: Line[]): { prerequisite: string; rest: Line[] } {
  if (!/^prerequisite:/.test(squeeze(body[0]?.text ?? ''))) {
    return { prerequisite: '', rest: body };
  }
  let end = 1;
  while (end < body.length && body[end]!.text.length < WRAPPED && !body[end]!.text.includes('.')) {
    end++;
  }
  const written = body.slice(0, end).map((line) => line.text).join(' ');
  return { prerequisite: written.replace(/^[^:]*:\s*/, ''), rest: body.slice(end) };
}

function draftMetamagic({ name, body, written }: Written): DraftEntry<PackMetamagic> {
  const cost = /^cost:?(\d+)sorcerypoint/.exec(squeeze(body[0]?.text ?? ''))?.[1];
  // The cost line is not part of the description.
  const costLines = Number(Boolean(cost));
  const description = toParagraphs(body.slice(costLines), PARAGRAPH);
  const notes: DraftNote[] = [];
  if (!cost) {
    notes.push({ kind: 'not-found', field: 'cost' });
  }
  return {
    entry: {
      key: slug(written),
      name: written,
      description,
      ...(cost && { cost: Number(cost), resource: 'srd-5.2.1/sorcery-points' }),
    },
    page: name.page,
    status: grade(notes),
    notes,
  };
}
