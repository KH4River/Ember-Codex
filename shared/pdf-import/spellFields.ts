import type { PackSpell } from '../models/ContentPack';
import type { DraftNote, Line, NoteKind } from './types';

export interface SpellFields {
  values: Partial<Pick<PackSpell, 'castingTime' | 'spellRange' | 'duration' | 'description'
    | 'concentration' | 'ritual' | 'verbal' | 'somatic' | 'material' | 'materialCostCp'>>;
  notes: DraftNote[];
}

type Field = 'castingTime' | 'spellRange' | 'components' | 'duration';

/** `checked` is the part of a value that has to be one of the accepted forms. */
interface ReadValue { checked: string; values: SpellFields['values']; materialText?: string }

/** A label as a scan may write it: any case, with spaces lost or added. */
function labelPattern(letters: string): string {
  return [...letters].join('\\s*');
}

const CASTING_TIME = labelPattern('castingtime');

/** `loose` is tried only after every repair, so that it cannot let a broken
 *  stock phrase through as written. */
interface FieldRule { label: RegExp; accepted: RegExp; loose?: RegExp; read: (value: string) => ReadValue }

const FIELDS: Record<Field, FieldRule> = {
  castingTime: {
    label: new RegExp(`^${CASTING_TIME}\\s*:\\s*`, 'i'),
    accepted: /^(Action|Bonus Action|Reaction, .+|Bonus Action, .+|\d+ minutes?|\d+ hours?|1 action|1 bonus action|1 reaction.*)$/i,
    read: readCastingTime,
  },
  spellRange: {
    label: new RegExp(`^${labelPattern('range')}\\s*:\\s*`, 'i'),
    accepted: /^(Self|Touch|Sight|Unlimited|Special|[\d,]+ (feet|foot|miles?))( \(.*\))?$/i,
    read: (value) => ({ checked: value, values: { spellRange: value } }),
  },
  components: {
    label: new RegExp(`^${labelPattern('component')}(\\s*s)?\\s*:\\s*`, 'i'),
    accepted: /^(V|S|M( \(.*\))?)(, (V|S|M( \(.*\))?))*$/,
    read: readComponents,
  },
  duration: {
    label: new RegExp(`^${labelPattern('duration')}\\s*:\\s*`, 'i'),
    accepted: /^(Instantaneous|Special|Until dispelled( or triggered)?|(up to )?\d+ (round|minute|hour|day)s?)$/i,
    loose: /^until \p{L}+( \p{L}+)*$/iu,
    read: readDuration,
  },
};

const NEW_PARAGRAPH = /^(Using a Higher-Level Spell Slot|Cantrip Upgrade|At Higher Levels)\./;
const COPPER = { GP: 100, SP: 10, CP: 1 };
/** The words the accepted values are made of, longest first so that `touch` is
 *  not read as `to`. */
const VALUE_WORDS = [
  'action', 'bonus', 'reaction', 'ritual', 'instantaneous', 'concentration', 'special', 'until',
  'dispelled', 'triggered', 'or', 'up', 'to', 'rounds', 'round', 'minutes', 'minute', 'hours', 'hour',
  'days', 'day', 'self', 'touch', 'sight', 'unlimited', 'feet', 'foot', 'miles', 'mile',
].sort((a, b) => b.length - a.length);
/** One word, number or comma. A scan writes the digit 1 as `l`. */
const TOKEN = new RegExp(`${VALUE_WORDS.join('|')}|[\\dl][\\dl,]*|,`, 'giy');

export function readSpellFields(body: Line[]): SpellFields {
  const result: SpellFields = { values: {}, notes: [] };
  const found = findLabels(body);
  noteUnread(body.slice(0, found[0]?.start ?? 0), result.notes);
  const read = (Object.keys(FIELDS) as Field[]).map((field) => readField(field, body, found, result));
  const fieldsEnd = Math.max(0, ...found.map((label) => valueEnd(body, found, label)));
  readDescription(body.slice(fieldsEnd), result);
  appendMaterial(read.find((value) => value?.materialText)?.materialText, result);
  return result;
}

interface Label { field: Field; start: number }

/** The first line carrying each label, in reading order. */
function findLabels(body: Line[]): Label[] {
  const found: Label[] = [];
  body.forEach((line, start) => {
    const field = (Object.keys(FIELDS) as Field[]).find((name) => FIELDS[name].label.test(line.text));
    if (field && !found.some((label) => label.field === field)) {
      found.push({ field, start });
    }
  });
  return found;
}

/** A value runs to the next label. The last one has only its own line, except
 *  that a duration takes a second one when that is what completes it. */
function valueEnd(body: Line[], found: Label[], label: Label): number {
  if (label.field === 'duration') {
    return durationEnd(body, label.start);
  }
  const next = found.find((other) => other.start > label.start);
  return next?.start ?? label.start + 1;
}

function durationEnd(body: Line[], start: number): number {
  const isDuration = (end: number) =>
    readValue('duration', valueText(body, 'duration', start, end)).accepted;
  if (!isDuration(start + 1) && isDuration(start + 2)) {
    return start + 2;
  }
  return start + 1;
}

function valueText(body: Line[], field: Field, start: number, end: number): string {
  return joinLines(body.slice(start, end)).replace(FIELDS[field].label, '');
}

function readField(field: Field, body: Line[], found: Label[], result: SpellFields): ReadValue | null {
  const label = found.find((candidate) => candidate.field === field);
  if (!label) {
    addNote(result.notes, 'not-found', field);
    return null;
  }
  const text = valueText(body, field, label.start, valueEnd(body, found, label));
  const value = readValue(field, cleanScan(field, text, result.notes));
  const { checked, values, accepted, repaired } = value;
  Object.assign(result.values, values);
  if (repaired) {
    addNote(result.notes, 'ocr-corrected', field);
  }
  if (!accepted) {
    let detail: string | undefined;
    // Components become three flags, so the text is kept in the note.
    if (field === 'components') {
      detail = checked;
    }
    addNote(result.notes, 'unexpected-value', field, detail);
  }
  return value;
}

/** A pack has no field for what the material is, so it ends the description. */
function appendMaterial(material: string | undefined, result: SpellFields): void {
  if (!material) {
    return;
  }
  const paragraphs = [result.values.description, `Material: ${material}`];
  result.values.description = paragraphs.filter(Boolean).join('\n\n');
}

/** Reads a value, repairing a scanned one only when that gives an accepted
 *  form. Otherwise it stays as written. */
function readValue(field: Field, written: string): ReadValue & { accepted: boolean; repaired: boolean } {
  const { accepted, loose, read } = FIELDS[field];
  const text = written.replace(/\.$/, '');
  for (const candidate of [text, text.replace(/\s+,/g, ','), respace(text)]) {
    const value = read(candidate);
    if (accepted.test(value.checked)) {
      return { ...value, accepted: true, repaired: candidate !== text };
    }
  }
  const value = read(text);
  return { ...value, accepted: loose?.test(value.checked) ?? false, repaired: false };
}

/** Spaces a value out again from its words, ignoring the scan's own spaces. A
 *  bracket is left alone, and so is a value holding anything else. */
function respace(text: string): string {
  const [head = '', ...bracket] = text.split('(');
  const squeezed = head.replace(/\s/g, '');
  const tokens = squeezed.match(TOKEN) ?? [];
  if (tokens.join('') !== squeezed) {
    return text;
  }
  // No word is made of digits and `l` alone, so such a token is a number.
  const words = tokens.map((token) => token.replace(/^[\dl,]+$/i, (number) => number.replace(/l/gi, '1')));
  const spaced = words.join(' ').replaceAll(' ,', ',');
  return [spaced, ...bracket].join(' (');
}

function readCastingTime(value: string): ReadValue {
  const castingTime = value.replace(/\s+or Ritual$/i, '');
  return { checked: castingTime, values: { castingTime, ritual: castingTime !== value } };
}

function readDuration(value: string): ReadValue {
  const duration = value.replace(/^Concentration,\s*/i, '');
  return { checked: duration, values: { duration, concentration: duration !== value } };
}

function readComponents(value: string): ReadValue {
  const letters = value.replace(/\(.*/, '').split(',').map((letter) => letter.trim());
  const material = /\((.*)\)/.exec(value)?.[1] ?? '';
  return {
    checked: value,
    materialText: material,
    values: {
      verbal: letters.includes('V'),
      somatic: letters.includes('S'),
      material: letters.includes('M'),
      materialCostCp: materialCost(material),
    },
  };
}

function materialCost(material: string): number {
  const cost = /(?<amount>[\d,]+)\+?\s*(?<coin>GP|SP|CP)\b/.exec(material)?.groups;
  if (!cost) {
    return 0;
  }
  return Number(cost['amount']?.replaceAll(',', '')) * COPPER[cost['coin'] as keyof typeof COPPER];
}

function readDescription(lines: Line[], result: SpellFields): void {
  const paragraphs: Line[][] = [];
  for (const line of lines) {
    if (paragraphs.length === 0 || line.indent || NEW_PARAGRAPH.test(line.text)) {
      paragraphs.push([line]);
    } else {
      paragraphs.at(-1)?.push(line);
    }
  }
  const text = paragraphs.map(joinLines).join('\n\n');
  if (!text) {
    addNote(result.notes, 'not-found', 'description');
    return;
  }
  const description = cleanScan('description', text, result.notes);
  result.values.description = description;
  if (holdsAnotherEntry(description)) {
    addNote(result.notes, 'may-hold-another-entry', 'description');
  }
}

function holdsAnotherEntry(description: string): boolean {
  return new RegExp(`${CASTING_TIME}\\s*:`, 'i').test(description)
    || (/\bAC \d/.test(description) && /\bHP \d/.test(description));
}

/** Rejoins a word split by a hyphen at the end of a line. */
function joinLines(lines: Line[]): string {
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

/** A scan reads `1d6` as `ld6`, which is safe to put right. A bullet inside a
 *  value is noise that cannot be. */
function cleanScan(field: string, value: string, notes: DraftNote[]): string {
  const cleaned = value.replace(/\bld(?=\d)/g, '1d');
  if (cleaned !== value) {
    addNote(notes, 'ocr-corrected', field);
  }
  if (cleaned.includes('•')) {
    addNote(notes, 'unexpected-value', field);
  }
  return cleaned;
}

function noteUnread(lines: Line[], notes: DraftNote[]): void {
  if (lines.length > 0) {
    addNote(notes, 'unread-text', 'description', joinLines(lines));
  }
}

/** One note of each kind per field. */
function addNote(notes: DraftNote[], kind: NoteKind, field: string, detail?: string): void {
  if (notes.some((note) => note.kind === kind && note.field === field)) {
    return;
  }
  const note: DraftNote = { kind, field };
  if (detail !== undefined) {
    note.detail = detail;
  }
  notes.push(note);
}
