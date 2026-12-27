import { EN, type MessageKey } from '../i18n/en';
import { hasMessage } from '../i18n/messages';
import { conditionLabel, languageLabel, skillLabel, toolLabel } from '../i18n/vocabulary';
import type { AuthoringOptions, ContentEntry, ContentKind, OptionTable } from '../models/Authoring';
import type { Translate } from '../packs/diagnostics';
import type { FormOption } from './form';

type LabelOf<Key> = Key extends `form.${infer Name}` ? Name : never;
export type FormLabel = LabelOf<MessageKey>;

/** What a record needs to describe itself: its words, and what can be picked. */
export interface FormContext {
  t: Translate;
  label: (name: FormLabel) => string;
  /** A stored code, in the words a player reads. */
  code: (code: string) => string;
  codes: (codes: readonly string[]) => FormOption[];
  abilities: FormOption[];
  damageTypes: FormOption[];
  ammunition: FormOption[];
  vocabulary: Pick<
    AuthoringOptions,
    'categories' | 'masteries' | 'properties' | 'rollScopes' | 'grantKinds'
  >;
  /** The installed rows of a table, after the ones the entry itself holds. */
  rows: (table: OptionTable) => FormOption[];
}

/** Makes the context of each draft. The installed rows become options once,
 *  because a draft changes with every key typed. */
export function contextMaker(
  options: AuthoringOptions,
  t: Translate,
): (kind: ContentKind, draft: ContentEntry) => FormContext {
  const code = (value: string) => codeText(value, t);
  const codes = (values: readonly string[]) =>
    values.map((value) => ({ value, label: code(value) }));
  const installed = installedRows(options, t);
  const fixed = {
    t,
    label: (name: FormLabel) => t({ key: `form.${name}` }),
    code,
    codes,
    abilities: options.abilities.map((ability) => ({
      value: ability,
      label: t({ key: `ability.${ability}` }),
    })),
    damageTypes: codes(options.damageTypes),
    ammunition: options.ammunition.map(({ ref, name, detail }) => option(ref, name, detail)),
    vocabulary: options,
  };
  return (kind, draft) => {
    const own = rowsInside(kind, draft, t);
    return { ...fixed, rows: (table) => withOwn(own[table] ?? [], installed(table)) };
  };
}

/** A stored code with no message yet: `two_handed` reads "Two Handed". */
function codeLabel(code: string): string {
  return code
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const CODE_PREFIXES = ['authoring.code', 'damage', 'school', 'size'];

export function codeText(code: string, t: Translate): string {
  for (const prefix of CODE_PREFIXES) {
    const key = `${prefix}.${code}`;
    if (hasMessage(EN, key)) return t({ key });
  }
  return codeLabel(code);
}

function option(ref: string, name: string, detail: string | null): FormOption {
  if (detail === null) return { value: ref, label: name };
  return { value: ref, label: name, hint: detail };
}

function installedRows(options: AuthoringOptions, t: Translate) {
  const made = new Map<OptionTable, FormOption[]>();
  return (table: OptionTable): FormOption[] => {
    const known = made.get(table);
    if (known !== undefined) return known;
    const rows = rowsOf(options, table, t);
    made.set(table, rows);
    return rows;
  };
}

function rowsOf(options: AuthoringOptions, table: OptionTable, t: Translate): FormOption[] {
  if (table === 'spell') {
    return options.rows.spell.map(({ ref, name, level, school }) =>
      option(ref, name, `${spellLevelText(level, t)} · ${codeText(school, t)}`),
    );
  }
  const label = FIXED_NAMES[table];
  return options.rows[table].map(({ ref, name, detail }) =>
    option(ref, label?.(ref, name, t) ?? name, detail),
  );
}

/** The tables whose names the app itself translates. */
const FIXED_NAMES: Partial<Record<OptionTable, typeof skillLabel>> = {
  skill: skillLabel,
  tool: toolLabel,
  language: languageLabel,
  condition: conditionLabel,
};

export function spellLevelText(level: number, t: Translate): string {
  if (level === 0) return t({ key: 'form.cantrip' });
  return t({ key: 'authoring.levelNumber', values: { level } });
}

/** A saved entry is installed too, so its own rows are dropped from the
 *  installed ones. Keys the app makes are unique across packs. */
function withOwn(own: FormOption[], installed: FormOption[]): FormOption[] {
  if (own.length === 0) return installed;
  const keys = new Set(own.map(({ value }) => value));
  return [...own, ...installed.filter(({ value }) => !keys.has(value.split('/').at(-1) ?? ''))];
}

/** The table each nested list of an entry is stored in. */
const INSIDE: Record<string, OptionTable> = {
  effects: 'effect',
  resources: 'resource',
  features: 'feature',
  options: 'feature',
};

type OwnRows = Partial<Record<OptionTable, FormOption[]>>;

function rowsInside(kind: ContentKind, draft: ContentEntry, t: Translate): OwnRows {
  const found: OwnRows = {};
  const add = (table: OptionTable, key: string, name: string) => {
    const label = name || t({ key: 'form.unnamed' });
    const rows = found[table] ?? [];
    found[table] = [...rows, option(key, label, t({ key: 'authoring.thisEntry' }))];
  };
  const visit = (value: unknown, table?: OptionTable): void => {
    if (Array.isArray(value)) {
      value.forEach((each) => visit(each, table));
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const { key, name } = value as { key?: string; name?: string };
    if (table !== undefined && key !== undefined) add(table, key, name ?? '');
    for (const [property, child] of Object.entries(value)) visit(child, INSIDE[property]);
  };
  visit(draft);
  if (kind === 'class') add('class', draft.key, draft.name);
  return found;
}
