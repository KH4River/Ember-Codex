import { type Catalog, type MessageKey } from './en';

/** The UI locales this build ships. A new catalogue extends this union. */
export type Locale = 'en' | 'es';

const LOCALES: readonly Locale[] = ['en', 'es'];

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** UI copy is data: rules code names a key and the view renders it, so no
 *  module outside the catalogue holds a sentence. A key that the catalogue
 *  does not have is a compile error. */
export interface MessageRef {
  key: MessageKey;
  values?: MessageValues;
}

/** A value can be a message of its own: the name of a condition is UI copy. */
export type MessageValues = Record<string, string | number | { key: MessageKey }>;

/** A sentence assembled from content text and catalogue messages. A list, not
 *  one string: a weapon note may be a pack sentence plus a mastery sentence,
 *  and the view joins the rendered parts. */
export type DisplayText = DisplayPart[];

export type DisplayPart =
  | { kind: 'text'; text: string }
  | { kind: 'message'; message: MessageRef };

export function text(value: string): DisplayText {
  return [{ kind: 'text', text: value }];
}

export function message(
  key: MessageKey,
  values?: Record<string, string | number>,
): DisplayText {
  return [{ kind: 'message', message: { key, values } }];
}

/** Content text for a stored key that is known to be plain text: a spell or
 *  item name, never a UI sentence. */
export function plainText(value: DisplayText): string | null {
  const first = value[0];
  if (value.length !== 1 || first === undefined || first.kind !== 'text') return null;
  return first.text;
}

/** Renders a display value with a catalogue. The view has its own translator;
 *  this is what tests and non-view callers use. */
export function renderDisplay(catalog: Catalog, value: DisplayText): string {
  return value
    .map((part) => (part.kind === 'text' ? part.text : translate(catalog, part.message)))
    .join(' ');
}

/** Fills `{name}` placeholders. A value the caller did not supply stays
 *  visible, so a gap in the sentence shows itself rather than hiding. */
export function translate(catalog: Catalog, message: MessageRef): string {
  const template = catalog[message.key];
  if (message.values === undefined) return template;
  return template.replaceAll(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = message.values?.[name];
    if (value === undefined) return placeholder;
    if (typeof value === 'object') return catalog[value.key];
    return String(value);
  });
}

/** A key read back from the database outlives the catalogue that wrote it. A
 *  removed key is not a reason to throw: the caller keeps its own fallback. */
export function hasMessage(catalog: Catalog, key: string): key is MessageKey {
  return Object.hasOwn(catalog, key);
}

/** A key a row stored; null when this build has no such message. */
export function storedMessage(
  catalog: Catalog,
  key: string,
  values: MessageValues | null,
): string | null {
  if (!hasMessage(catalog, key)) return null;
  return translate(catalog, { key, values: values ?? undefined });
}
