import type { ContentEntry } from '../models/Authoring';
import { pickedOptions, type FormBody, type FormField, type FormPart, type FormRow } from './form';

export interface EntryPreview {
  name: string;
  /** The switches that are on. */
  tags: string;
  rows: { label: string; value: string }[];
  text: string;
  parts: { title: string; lines: string[] }[];
}

/** An entry as a reader sees it, from what its form shows. */
export function entryPreview(entry: ContentEntry, body: FormBody): EntryPreview {
  const { description } = entry as { description?: string | null };
  return {
    name: entry.name,
    tags: body.fields.flatMap(tag).join(' · '),
    rows: body.fields
      .filter(({ key }) => key !== 'name' && key !== 'description')
      .flatMap(fieldRow),
    text: description ?? '',
    parts: body.parts.map((part) => ({ title: part.title, lines: partLines(part) })),
  };
}

function tag(field: FormField): string[] {
  if (field.kind === 'toggle' && field.value) return [field.label];
  return [];
}

function fieldRow(field: FormField): { label: string; value: string }[] {
  const value = fieldText(field);
  if (value === null) return [];
  return [{ label: field.label, value }];
}

/** Null when there is nothing to say: an empty box, a zero or a switch off. */
function fieldText(field: FormField): string | null {
  if (field.kind === 'toggle') return null;
  if (field.kind === 'many') {
    const names = pickedOptions(field).map(({ label }) => label);
    if (names.length === 0) return null;
    return names.join(', ');
  }
  if (field.value === '' || (field.kind === 'number' && field.value === '0')) return null;
  if (field.kind !== 'choice') return field.value;
  return field.options.find(({ value }) => value === field.value)?.label ?? null;
}

function partLines(part: FormPart): string[] {
  if (part.kind === 'field') return fieldRow(part.field).map(({ value }) => value);
  if (part.kind === 'group') return bodyLines(part.body());
  if (part.kind === 'levels') return [];
  return part.rows.map(rowLine).filter((line) => line !== '');
}

function rowLine(row: FormRow): string {
  if (row.title === null) return bodyLines(row.body()).join(' · ');
  return [row.title, row.summary].filter((words) => words !== '').join(': ');
}

function bodyLines(body: FormBody): string[] {
  const own = body.fields.flatMap(fieldLine);
  return [...own, ...body.parts.map(({ title }) => title)];
}

/** A choice says what it is; a number needs its label. */
function fieldLine(field: FormField): string[] {
  const value = fieldText(field);
  if (value === null) return tag(field);
  if (field.kind === 'choice') return [value];
  return [`${field.label}: ${value}`];
}
