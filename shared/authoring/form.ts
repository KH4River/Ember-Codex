import { rollDice } from '../characters/combat';
import { matchesName } from '../characters/listRows';
import type { Translate } from '../packs/diagnostics';
import type { ContentEntry } from '../models/Authoring';

/** What a form shows and what each press does, for both apps to draw. A record
 *  is described by a function of its `Place`; nested records nest the same
 *  shape, so one renderer draws them all. */

/** One change to the entry being written. */
export type Edit = (draft: ContentEntry) => ContentEntry;

/** A value inside the draft, and the edit that changes it. */
export interface Place<T> {
  value: T;
  change: (update: (value: T) => T) => Edit;
}

export interface FormOption {
  value: string;
  label: string;
  /** A second line that tells it from an option of the same name. */
  hint?: string;
}

interface FieldBase {
  key: string;
  label: string;
  /** Takes a whole line where the view has columns. */
  wide?: boolean;
}

export type TextField = FieldBase & {
  kind: 'text';
  value: string;
  multiline?: boolean;
  placeholder?: string;
  required?: boolean;
  /** It is rolled, so it has to read as dice. */
  dice?: boolean;
  change: (raw: string) => Edit;
};

export type NumberField = FieldBase & {
  kind: 'number';
  value: string;
  min?: number;
  max?: number;
  step?: number;
  change: (raw: string) => Edit;
};

export type ToggleField = FieldBase & {
  kind: 'toggle';
  value: boolean;
  change: (on: boolean) => Edit;
};

export type ChoiceField = FieldBase & {
  kind: 'choice';
  value: string;
  options: FormOption[];
  change: (value: string) => Edit;
};

export type ManyField = FieldBase & {
  kind: 'many';
  value: string[];
  options: FormOption[];
  change: (values: string[]) => Edit;
};

/** Adds the option, or takes it out when it is already picked. */
export function pressOption(field: ManyField, value: string): Edit {
  if (!field.value.includes(value)) return field.change([...field.value, value]);
  return field.change(field.value.filter((each) => each !== value));
}

/** The picks in the order of the options, which are sorted for reading. */
export function pickedOptions({ options, value }: ManyField): FormOption[] {
  const picked = new Set(value);
  return options.filter((option) => picked.has(option.value));
}

export type FormField = TextField | NumberField | ToggleField | ChoiceField | ManyField;

/** An entry of the "What does it do?" menu, or the button of a list. */
export interface FormAdd {
  key: string;
  label: string;
  /** The menu heading it is listed under. */
  heading: string | null;
  edit: Edit;
  /** The record it makes, by list and row, for the view to open. */
  opens: RowStep | null;
}

/** One step from a record to the one inside it. */
export interface RowStep {
  part: string;
  row: string;
}

export interface FormRow {
  key: string;
  /** Null for a short row, which shows its fields at once. A titled row opens. */
  title: string | null;
  summary: string;
  /** The subheading it goes under, for a list long enough to need them. */
  group: string | null;
  /** Removing it would lose something written, so the view asks first. */
  asks: boolean;
  remove: Edit;
  body: () => FormBody;
}

/** One line of a table by level. */
export interface LevelRow {
  level: number;
  cells: LevelCell[];
  /** Fills the level from the one before. Null for the first. */
  copyAbove: Edit | null;
}

export interface LevelCell {
  key: string;
  label: string;
  value: string;
  /** What an empty cell counts as. */
  placeholder: string;
  change: (raw: string) => Edit;
}

export type FormPart = {
  key: string;
  title: string;
  /** Null for a part the record cannot be without. */
  remove: Edit | null;
} & (
  | { kind: 'field'; field: FormField }
  | { kind: 'group'; body: () => FormBody }
  | { kind: 'list'; rows: FormRow[]; adds: FormAdd[] }
  | { kind: 'levels'; columns: string[]; rows: LevelRow[]; isEmpty: boolean }
);

export interface FormBody {
  fields: FormField[];
  parts: FormPart[];
  /** The parts not added yet. */
  adds: FormAdd[];
  /** What the menu of those parts asks, when not what the record does. */
  menu?: string;
  /** It is a part of the record around it, not one of its own. */
  inGroup?: true;
}

/** A part as a record declares it: shown once the draft has it, and offered in
 *  the menu until then. */
export type PartSpec = { shown: FormPart } | { offered: FormAdd };

export function formBody(fields: FormField[], specs: PartSpec[] = []): FormBody {
  const body: FormBody = { fields, parts: [], adds: [] };
  for (const spec of specs) {
    if ('shown' in spec) body.parts.push(spec.shown);
    else body.adds.push(spec.offered);
  }
  return body;
}

/** What a closed record says it holds. */
export function shownTitles(specs: PartSpec[]): string {
  const titles: string[] = [];
  for (const spec of specs) {
    if ('shown' in spec) titles.push(spec.shown.title);
  }
  return summaryOf(titles);
}

/** The first two things, and how many more there are. */
export function summaryOf(things: string[]): string {
  const shown = things.slice(0, 2);
  if (things.length > 2) shown.push(`+${things.length - 2}`);
  return shown.join(' · ');
}

// ---- places ----

/** The keys of `T` whose value is a `V`, required or not. */
export type KeysTo<T, V> = {
  [K in keyof T]-?: Exclude<T[K], undefined | null> extends V ? K : never;
}[keyof T] &
  string;

type Filled<T> = Exclude<T, undefined | null>;

/** Leaves a key out of the record rather than keeping it undefined, so an
 *  entry opened and saved untouched is the same entry. */
export function withKey<T, K extends keyof T>(value: T, key: K, next: T[K] | undefined): T {
  if (next !== undefined) return { ...value, [key]: next };
  const rest = { ...value };
  delete rest[key];
  return rest;
}

export function setKey<T, K extends keyof T>(
  place: Place<T>,
  key: K,
  next: T[K] | undefined,
): Edit {
  return place.change((value) => withKey(value, key, next));
}

/** The value under `key`, which the caller knows is there. */
export function inside<T, K extends keyof T>(place: Place<T>, key: K): Place<Filled<T[K]>> {
  return {
    value: place.value[key] as Filled<T[K]>,
    change: (update) =>
      place.change((value) => withKey(value, key, update(value[key] as Filled<T[K]>))),
  };
}

function rowAt<T>(place: Place<T[]>, at: number): Place<T> {
  return {
    value: place.value[at] as T,
    change: (update) =>
      place.change((rows) =>
        rows.map((row, index) => {
          if (index === at) return update(row);
          return row;
        }),
      ),
  };
}

/** A record that is only being described. */
export function readOnlyPlace<T>(value: T): Place<T> {
  return { value, change: () => (draft) => draft };
}

// ---- fields ----

interface Wide {
  wide?: boolean;
}

type TextRules = Partial<
  Pick<TextField, 'wide' | 'multiline' | 'placeholder' | 'required' | 'dice'>
>;

export function textField<T>(
  place: Place<T>,
  key: KeysTo<T, string>,
  label: string,
  extra: TextRules = {},
): TextField {
  const change = (raw: string) => setKey(place, key, raw as T[typeof key]);
  return { kind: 'text', key, label, value: textOf(place.value[key]), change, ...extra };
}

/** Text that is left out of the entry while it is empty. */
export function optionalText<T>(
  place: Place<T>,
  key: KeysTo<T, string>,
  label: string,
  extra: Omit<TextRules, 'required'> = {},
): TextField {
  const change = (raw: string) => {
    if (raw.trim() === '') return setKey(place, key, undefined);
    return setKey(place, key, raw as T[typeof key]);
  };
  return { kind: 'text', key, label, value: textOf(place.value[key]), change, ...extra };
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  return '';
}

interface NumberRules extends Wide {
  min?: number;
  max?: number;
  step?: number;
}

export function numberField<T>(
  place: Place<T>,
  key: KeysTo<T, number>,
  label: string,
  { fallback = 0, ...rules }: NumberRules & { fallback?: number } = {},
): NumberField {
  const value = String(place.value[key] ?? fallback);
  const change = (raw: string) => setKey(place, key, (numberOf(raw) ?? fallback) as T[typeof key]);
  return { kind: 'number', key, label, value, change, ...rules };
}

/** A number that is left out of the entry while its box is empty, or written
 *  as `empty` where the entry needs the key. */
export function optionalNumber<T>(
  place: Place<T>,
  key: KeysTo<T, number>,
  label: string,
  { empty, ...rules }: NumberRules & { empty?: null } = {},
): NumberField {
  const value = String(place.value[key] ?? '');
  const change = (raw: string) =>
    setKey(place, key, (numberOf(raw) ?? empty) as T[typeof key] | undefined);
  return { kind: 'number', key, label, value, change, ...rules };
}

/** A blank box is absent, not zero. */
export function numberOf(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  // A phone keyboard may type a comma for the decimal mark.
  const value = Number(raw.replace(',', '.'));
  if (Number.isNaN(value)) return undefined;
  return value;
}

export function toggleField<T>(
  place: Place<T>,
  key: KeysTo<T, boolean>,
  label: string,
): ToggleField {
  const change = (on: boolean) => setKey(place, key, on as T[typeof key]);
  return { kind: 'toggle', key, label, value: place.value[key] === true, change };
}

/** A toggle that is left out of the entry while it is off. */
export function optionalToggle<T>(
  place: Place<T>,
  key: KeysTo<T, boolean>,
  label: string,
): ToggleField {
  const change = (on: boolean) => {
    if (on) return setKey(place, key, true as T[typeof key]);
    return setKey(place, key, undefined);
  };
  return { kind: 'toggle', key, label, value: place.value[key] === true, change };
}

export function choiceField<T>(
  place: Place<T>,
  key: KeysTo<T, string>,
  label: string,
  options: FormOption[],
): ChoiceField {
  const value = textOf(place.value[key]);
  return {
    kind: 'choice',
    key,
    label,
    value,
    options: withValues(options, [value]),
    change: (picked) => setKey(place, key, picked as T[typeof key]),
  };
}

/** A choice that says what the record is. Another kind starts it again, with
 *  what `next` makes of it. */
export function kindField<T, K extends KeysTo<T, string>>(
  place: Place<T>,
  key: K,
  label: string,
  options: FormOption[],
  next: (picked: Filled<T[K]>, value: T) => T,
): ChoiceField {
  return {
    ...choiceField(place, key, label, options),
    change: (picked) =>
      place.change((value) => {
        if (value[key] === picked) return value;
        return next(picked as Filled<T[K]>, value);
      }),
  };
}

/** A choice that may be left unmade. `none` names its empty option, and `empty`
 *  is what the entry holds then. */
export function optionalChoice<T>(
  place: Place<T>,
  key: KeysTo<T, string>,
  label: string,
  options: FormOption[],
  none: string,
  empty?: null,
): ChoiceField {
  const field = choiceField(place, key, label, options);
  return {
    ...field,
    options: [{ value: '', label: none }, ...field.options],
    change: (picked) => {
      if (picked === '') return setKey(place, key, empty as T[typeof key] | undefined);
      return field.change(picked);
    },
  };
}

/** Any number of the options. */
export function manyField<T>(
  place: Place<T>,
  key: KeysTo<T, readonly string[]>,
  label: string,
  options: FormOption[],
): ManyField {
  const value = [...((place.value[key] ?? []) as readonly string[])];
  const change = (values: string[]) => setKey(place, key, values as T[typeof key]);
  return { kind: 'many', key, label, value, options: withValues(options, value), change };
}

/** `manyField` for a list the file writes as `[{ skill }, …]`. */
export function manyObjects<T, K extends string>(
  place: Place<T>,
  key: KeysTo<T, readonly Record<K, string>[]>,
  name: K,
  label: string,
  options: FormOption[],
): ManyField {
  const value = ((place.value[key] ?? []) as readonly Record<K, string>[]).map((row) => row[name]);
  const change = (values: string[]) =>
    setKey(place, key, values.map((each) => ({ [name]: each })) as T[typeof key]);
  return { kind: 'many', key, label, value, options: withValues(options, value), change };
}

/** A pick whose pack is gone keeps its key as the label, so it can be seen and
 *  taken out. */
function withValues(options: FormOption[], values: readonly string[]): FormOption[] {
  const missing = values.filter(
    (value) => value !== '' && !options.some((option) => option.value === value),
  );
  if (missing.length === 0) return options;
  return [...options, ...missing.map((value) => ({ value, label: value }))];
}

// ---- parts ----

interface PartWords {
  title: string;
  heading?: string | null;
}

type RowOf<T> = Filled<T> extends readonly (infer Row)[] ? Row : never;

export interface ListSpec<Row> extends PartWords {
  /** The record cannot be without it, so it is always shown. */
  needed?: boolean;
  /** What each button of the list adds. */
  starts: { label: string; start: () => Row }[];
  /** A titled row opens on its own. */
  card?: (row: Row) => { title: string; summary: string; group?: string };
  /** The order rows are shown in, when not the order they were added. */
  order?: (a: Row, b: Row) => number;
  body: (place: Place<Row>) => FormBody;
}

/** The part of a record kept under `key`: shown when the record has it, else
 *  offered in the menu. */
export function partOf<T, K extends keyof T & string>(place: Place<T>, key: K) {
  return {
    /** A single value, removed as a whole. */
    field: (
      start: () => Filled<T[K]>,
      field: (place: Place<T>) => FormField,
      heading?: string,
    ): PartSpec => fieldPart(place, key, start, field(place), heading),
    /** A record inside the record. */
    group: (
      words: PartWords,
      start: () => Filled<T[K]>,
      body: (place: Place<Filled<T[K]>>) => FormBody,
    ): PartSpec => groupPart(place, key, words, start, body),
    list: (spec: ListSpec<RowOf<T[K]>>): PartSpec => listPart(place, key, spec),
  };
}

function fieldPart<T, K extends keyof T & string>(
  place: Place<T>,
  key: K,
  start: () => Filled<T[K]>,
  field: FormField,
  heading: string | null = null,
): PartSpec {
  const { label } = field;
  if (isAbsent(place.value[key])) {
    return { offered: { key, label, heading, edit: setKey(place, key, start()), opens: null } };
  }
  return {
    shown: { kind: 'field', key, title: label, field, remove: setKey(place, key, undefined) },
  };
}

function groupPart<T, K extends keyof T & string>(
  place: Place<T>,
  key: K,
  { title, heading = null }: PartWords,
  start: () => Filled<T[K]>,
  body: (place: Place<Filled<T[K]>>) => FormBody,
): PartSpec {
  if (isAbsent(place.value[key])) {
    const edit = setKey(place, key, start());
    return { offered: { key, label: title, heading, edit, opens: null } };
  }
  return {
    shown: {
      kind: 'group',
      key,
      title,
      body: () => ({ inGroup: true, ...body(inside(place, key)) }),
      remove: setKey(place, key, undefined),
    },
  };
}

/** A list as a place. An empty one is left out unless the record needs it. */
function rowsPlace<T, K extends keyof T & string>(
  place: Place<T>,
  key: K,
  needed: boolean,
): Place<RowOf<T[K]>[]> {
  type Rows = RowOf<T[K]>[];
  return {
    value: (place.value[key] ?? []) as Rows,
    change: (update) =>
      place.change((value) => {
        const next = update((value[key] ?? []) as Rows);
        if (next.length === 0 && !needed) return withKey(value, key, undefined);
        return withKey(value, key, next as T[K]);
      }),
  };
}

function listPart<T, K extends keyof T & string>(
  place: Place<T>,
  key: K,
  spec: ListSpec<RowOf<T[K]>>,
): PartSpec {
  const { title, heading = null, needed = false } = spec;
  const all = rowsPlace(place, key, needed);
  const adds = spec.starts.map((start) => rowAdd(all, key, start, spec.card !== undefined));
  const [only] = adds;
  if (all.value.length === 0 && !needed) {
    if (adds.length === 1 && only !== undefined) {
      return { offered: { ...only, key, label: title, heading } };
    }
    // A list of several kinds opens empty, to ask which one.
    if (isAbsent(place.value[key])) {
      const edit = setKey(place, key, [] as unknown as T[K]);
      return { offered: { key, label: title, heading, edit, opens: null } };
    }
  }
  let remove: Edit | null = setKey(place, key, undefined);
  if (needed) remove = null;
  const rows = inOrder(all.value, spec).map(({ row, at }) => formRow(all, row, at, spec));
  return { shown: { kind: 'list', key, title, rows, adds, remove } };
}

function rowAdd<Row>(
  all: Place<Row[]>,
  part: string,
  { label, start }: ListSpec<Row>['starts'][number],
  isCard: boolean,
): FormAdd {
  const made = start();
  let opens: RowStep | null = null;
  if (isCard) opens = { part, row: rowKey(made, all.value.length) };
  const edit = all.change((rows) => [...rows, made]);
  return { key: label, label, heading: null, edit, opens };
}

function inOrder<Row>(rows: Row[], { order }: ListSpec<Row>): { row: Row; at: number }[] {
  const numbered = rows.map((row, at) => ({ row, at }));
  if (order === undefined) return numbered;
  return numbered.sort((a, b) => order(a.row, b.row));
}

function formRow<Row>(all: Place<Row[]>, row: Row, at: number, spec: ListSpec<Row>): FormRow {
  const card = spec.card?.(row);
  return {
    key: rowKey(row, at),
    title: card?.title ?? null,
    summary: card?.summary ?? '',
    group: card?.group ?? null,
    asks: card !== undefined && card.summary !== '',
    remove: all.change((rows) => rows.filter((_row, index) => index !== at)),
    body: () => spec.body(rowAt(all, at)),
  };
}

function rowKey(row: unknown, at: number): string {
  const { key } = (row ?? {}) as { key?: unknown };
  if (typeof key === 'string') return key;
  return String(at);
}

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null;
}

/** The draft itself, as the place every other one is inside. */
export function wholeEntry<E extends ContentEntry>(entry: E): Place<E> {
  return { value: entry, change: (update) => (draft) => update(draft as E) };
}

// ---- the menu ----

/** A menu this short reads without headings. */
const HEADINGS_FROM = 9;

/** What the button of the menu says. */
export function menuText({ menu, inGroup }: FormBody, t: Translate): string {
  if (menu !== undefined) return menu;
  if (inGroup) return t({ key: 'authoring.addMore' });
  return t({ key: 'authoring.whatDoesItDo' });
}

/** The parts not added yet, under their headings when there are many. */
export function menuGroups(adds: FormAdd[]): { heading: string | null; adds: FormAdd[] }[] {
  if (adds.length < HEADINGS_FROM) return [{ heading: null, adds }];
  const headings = [...new Set(adds.map(({ heading }) => heading))];
  return headings.map((heading) => ({
    heading,
    adds: adds.filter((add) => add.heading === heading),
  }));
}

/** A list's rows under their subheadings, in the order they come. */
export function rowGroups(rows: FormRow[]): { heading: string | null; rows: FormRow[] }[] {
  const headings = [...new Set(rows.map(({ group }) => group))];
  return headings.map((heading) => ({
    heading,
    rows: rows.filter((row) => row.group === heading),
  }));
}

// ---- records inside records ----

/** The rows a path opens, outermost first. It stops at a row that is gone. */
export function openedRows(body: FormBody, path: readonly RowStep[]): FormRow[] {
  const [step, ...deeper] = path;
  if (step === undefined) return [];
  const row = listRows(body, step.part).find((each) => each.key === step.row);
  if (row === undefined) return [];
  return [row, ...openedRows(row.body(), deeper)];
}

/** The row that is open in the record at `at`, or null. */
export function stepInto(path: readonly RowStep[], at: readonly RowStep[]): RowStep | null {
  const inside = at.every((step, index) => isStep(path[index], step));
  if (!inside) return null;
  return path[at.length] ?? null;
}

/** The path to the titled record around the innermost open one. */
export function pathAround(opened: readonly FormRow[], path: readonly RowStep[]): RowStep[] {
  let end = Math.max(opened.length - 1, 0);
  while (opened[end - 1]?.title === null) end -= 1;
  return path.slice(0, end);
}

function isStep(one: RowStep | undefined, other: RowStep): boolean {
  return one?.part === other.part && one.row === other.row;
}

function listRows({ parts }: FormBody, key: string): FormRow[] {
  const part = parts.find((each) => each.key === key);
  if (part?.kind !== 'list') return [];
  return part.rows;
}

export interface FieldProblem {
  kind: 'empty' | 'dice';
  /** The records around the field, then its label. */
  trail: string[];
}

/** Every field that has to be filled and is not, or that cannot be rolled. */
export function fieldProblems(body: FormBody, trail: string[] = []): FieldProblem[] {
  return [
    ...body.fields.flatMap((field) => problemOf(field, trail)),
    ...body.parts.flatMap((part) => partProblems(part, trail)),
  ];
}

function partProblems(part: FormPart, trail: string[]): FieldProblem[] {
  if (part.kind === 'levels') return [];
  if (part.kind === 'group') return fieldProblems(part.body(), [...trail, part.title]);
  if (part.kind === 'list') {
    return part.rows.flatMap((row) =>
      fieldProblems(row.body(), [...trail, row.title ?? part.title]),
    );
  }
  // A list the player added says nothing until something is picked.
  const { field } = part;
  if (field.kind === 'many' && field.value.length === 0) {
    return [{ kind: 'empty', trail: [...trail, field.label] }];
  }
  return problemOf(field, trail);
}

function problemOf(field: FormField, trail: string[]): FieldProblem[] {
  const at = [...trail, field.label];
  if (isEmpty(field)) return [{ kind: 'empty', trail: at }];
  if (field.kind === 'text' && field.dice === true && field.value !== '' && !isDice(field.value)) {
    return [{ kind: 'dice', trail: at }];
  }
  return [];
}

/** What content writes where the dice are not dice: a Hit Point Die is spent,
 *  or half the damage dealt comes back. */
const DICE_WORDS = ['HIT_DIE', 'HALF'];

function isDice(text: string): boolean {
  return DICE_WORDS.includes(text) || rollDice(text) !== null;
}

function isEmpty(field: FormField): boolean {
  if (field.kind === 'text') return field.required === true && field.value.trim() === '';
  if (field.kind !== 'choice' || field.value !== '') return false;
  return !field.options.some(({ value }) => value === '');
}

// ---- long lists ----

/** A field with more options than this is searched rather than scrolled. */
export const SEARCH_FROM = 13;
const SHOWN_AT_ONCE = 50;
const PICKS_AT_ONCE = 12;

export function isLongList({ options }: { options: readonly FormOption[] }): boolean {
  return options.length >= SEARCH_FROM;
}

/** The picks shown before the player asks for all of them. */
export function firstPicks(picked: FormOption[]): FormOption[] {
  return picked.slice(0, PICKS_AT_ONCE);
}

/** An option of a long list. `name` is what a search matches, where the label
 *  says more. */
interface Searched {
  label: string;
  name?: string;
}

/** The options a search shows, and how many matched. */
export function searchOptions<Option extends Searched>(
  options: readonly Option[],
  query: string,
): { shown: Option[]; found: number } {
  const found = options.filter(({ name, label }) => matchesName(name ?? label, query));
  return { shown: found.slice(0, SHOWN_AT_ONCE), found: found.length };
}

/** What a search leaves out, or null when it shows everything. */
export function narrowText(
  { shown, found }: { shown: readonly unknown[]; found: number },
  query: string,
  t: Translate,
): string | null {
  if (found === 0) return t({ key: 'authoring.noMatch', values: { query } });
  if (found === shown.length) return null;
  return t({ key: 'authoring.narrow', values: { shown: shown.length, count: found } });
}
