import type { MessageKey } from '../i18n/en';
import type { Translate } from '../packs/diagnostics';
import { codeLabel, numberFrom, optionalNumberFrom, type ItemEdit } from './itemDraft';

/** The shapes the item form is described in, and the makers of each field. A
 *  view draws them and applies the edit a press or a keystroke names. */

export interface ItemOption {
  value: string;
  label: string;
}

interface FieldBase {
  label: string;
  /** Takes a whole line where the view has columns. */
  wide?: boolean;
}

export type ItemField = FieldBase &
  (
    | {
        kind: 'text';
        value: string;
        multiline?: boolean;
        placeholder?: string;
        required?: boolean;
        change: (raw: string) => ItemEdit;
      }
    | {
        kind: 'number';
        value: string;
        min?: number;
        max?: number;
        step?: number;
        change: (raw: string) => ItemEdit;
      }
    | { kind: 'toggle'; value: boolean; change: (on: boolean) => ItemEdit }
    | {
        kind: 'choice';
        value: string;
        options: ItemOption[];
        change: (value: string) => ItemEdit;
      }
    | {
        kind: 'many';
        value: string[];
        options: ItemOption[];
        change: (values: string[]) => ItemEdit;
      }
  );

export type ItemToggle = Extract<ItemField, { kind: 'toggle' }>;

export interface ItemAdd {
  label: string;
  edit: ItemEdit;
}

export interface ItemRow {
  title: string | null;
  fields: ItemField[];
  adds: ItemAdd[];
  rows: ItemRow[];
  remove: ItemEdit;
}

export type ItemSectionId =
  | 'damage'
  | 'abilityModifiers'
  | 'rollModifiers'
  | 'recharge'
  | 'speeds'
  | 'senses'
  | 'grants'
  | 'conditionModifiers'
  | 'damageModifiers'
  | 'actionOverrides'
  | 'armourClass'
  | 'timing'
  | 'costs'
  | 'mitigation'
  | 'reroll'
  | 'slotRestore'
  | 'steps';

export interface ItemSection {
  id: ItemSectionId;
  title: string | null;
  /** What it holds: its rows, else its filled fields; a switched block is 1. */
  count: number;
  fields: ItemField[];
  adds: ItemAdd[];
  rows: ItemRow[];
}

/** One effect or action. */
export interface ItemEntry {
  key: string;
  title: string;
  summary: string;
  remove: ItemEdit;
  fields: ItemField[];
  sections: ItemSection[];
}

type Extra = { wide?: boolean };

export function textField(
  label: string,
  value: string | undefined,
  change: (raw: string) => ItemEdit,
  extra: Extra & { multiline?: boolean; placeholder?: string; required?: boolean } = {}
): ItemField {
  return { kind: 'text', label, value: value ?? '', change, ...extra };
}

/** Text that is left out of the draft while it is empty. */
export function optionalText(
  label: string,
  value: string | undefined,
  patch: (value: string | undefined) => ItemEdit,
  extra: Extra & { multiline?: boolean; placeholder?: string } = {}
): ItemField {
  return textField(label, value, (raw) => patch(raw || undefined), extra);
}

type NumberRules = Extra & { min?: number; max?: number; step?: number };

export function numberField(
  label: string,
  value: number,
  patch: (value: number) => ItemEdit,
  rules: NumberRules & { fallback?: number } = {}
): ItemField {
  const { fallback = 0, ...extra } = rules;
  return {
    kind: 'number',
    label,
    value: String(value),
    change: (raw) => patch(numberFrom(raw, fallback)),
    ...extra,
  };
}

/** A number that is left out of the draft while its box is empty. */
export function optionalNumber(
  label: string,
  value: number | undefined,
  patch: (value: number | undefined) => ItemEdit,
  rules: NumberRules = {}
): ItemField {
  return {
    kind: 'number',
    label,
    value: String(value ?? ''),
    change: (raw) => patch(optionalNumberFrom(raw)),
    ...rules,
  };
}

export function toggleField(
  label: string,
  value: boolean,
  change: (on: boolean) => ItemEdit
): ItemToggle {
  return { kind: 'toggle', label, value, change };
}

export function choiceField<Value extends string>(
  label: string,
  value: Value | undefined,
  options: ItemOption[],
  patch: (value: Value) => ItemEdit
): ItemField {
  return {
    kind: 'choice',
    label,
    value: value ?? '',
    options,
    change: (picked) => patch(picked as Value),
  };
}

/** A choice that may be left unmade: its empty value leaves it out. */
export function optionalChoice<Value extends string>(
  label: string,
  value: Value | undefined,
  none: string,
  options: ItemOption[],
  patch: (value: Value | undefined) => ItemEdit
): ItemField {
  const all = [{ value: '', label: none }, ...options];
  return choiceField<Value>(label, value, all, (picked) => patch(picked || undefined));
}

export function manyField<Value extends string>(
  label: string,
  value: readonly Value[] | undefined,
  options: ItemOption[],
  patch: (values: Value[]) => ItemEdit,
  extra: Extra = {}
): ItemField {
  return {
    kind: 'many',
    label,
    value: [...(value ?? [])],
    options,
    change: (values) => patch(values as Value[]),
    ...extra,
  };
}

export function codeOptions(codes: readonly string[]): ItemOption[] {
  return codes.map((code) => ({ value: code, label: codeLabel(code) }));
}

/** Ability codes read as they are stored. */
export function abilityOptions(codes: readonly string[]): ItemOption[] {
  return codes.map((code) => ({ value: code, label: code }));
}

export function refOptions(choices: readonly { ref: string; name: string }[]): ItemOption[] {
  return choices.map(({ ref, name }) => ({ value: ref, label: name }));
}

export function label(t: Translate, key: MessageKey): string {
  return t({ key });
}

export function section(
  id: ItemSectionId,
  title: string | null,
  parts: { fields?: ItemField[]; adds?: ItemAdd[]; rows?: ItemRow[] }
): ItemSection {
  const { fields = [], adds = [], rows = [] } = parts;
  return { id, title, count: countOf(fields, rows), fields, adds, rows };
}

function countOf(fields: ItemField[], rows: ItemRow[]): number {
  const [first] = fields;
  if (first?.kind === 'toggle') return Number(first.value);
  if (rows.length > 0) return rows.length;
  return fields.filter(isFilled).length;
}

function isFilled(field: ItemField): boolean {
  if (field.kind === 'toggle') return field.value;
  return field.value.length > 0;
}
