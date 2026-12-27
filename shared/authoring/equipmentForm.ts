import type {
  PackProficiencyChoice,
  PackStartingEquipment,
  PackStartingEquipmentEntry,
} from '../models/ContentPack';
import { newKey } from '../packs/copyEntry';
import type { FormContext } from './context';
import {
  choiceField,
  formBody,
  manyField,
  partOf,
  numberField,
  textField,
  type FormBody,
  type FormField,
  type ListSpec,
  type Place,
} from './form';

export const newPool = (): PackProficiencyChoice => ({ choose: 1, from: [] });

/** So many of these. */
export function poolBody(
  place: Place<PackProficiencyChoice>,
  table: 'skill' | 'tool',
  context: FormContext,
): FormBody {
  const { label } = context;
  return formBody([
    numberField(place, 'choose', label('choose'), { min: 1, fallback: 1 }),
    manyField(place, 'from', label('fromThese'), context.rows(table)),
  ]);
}

/** One package a class or a background starts with. */
export function equipmentList(
  context: FormContext,
  heading?: string,
): ListSpec<PackStartingEquipment> {
  const { label } = context;
  return {
    title: label('startingEquipment'),
    heading,
    starts: [
      { label: label('addPackage'), start: () => ({ key: newKey(), name: '', entries: [] }) },
    ],
    card: ({ name }) => ({ title: name || label('unnamed'), summary: '' }),
    body: (place) =>
      formBody(
        [textField(place, 'name', label('name'), { required: true, wide: true })],
        [
          partOf(place, 'entries').list({
            title: label('packageEntries'),
            needed: true,
            starts: [
              { label: label('addItem'), start: () => ({ item: '', quantity: 1 }) },
              { label: label('addMoney'), start: () => ({ moneyCp: 100 }) },
              { label: label('addItemChoice'), start: () => ({ choose: 1, from: [] }) },
            ],
            body: (row) => formBody(packageFields(row, context)),
          }),
        ],
      ),
  };
}

type EntryWith<Key extends string> = Extract<PackStartingEquipmentEntry, Record<Key, unknown>>;

function packageFields(
  place: Place<PackStartingEquipmentEntry>,
  context: FormContext,
): FormField[] {
  const { label } = context;
  if ('moneyCp' in place.value) {
    const money = place as unknown as Place<EntryWith<'moneyCp'>>;
    return [numberField(money, 'moneyCp', label('cost'), { min: 0 })];
  }
  if ('item' in place.value) {
    const item = place as unknown as Place<EntryWith<'item'>>;
    return [
      choiceField(item, 'item', label('item'), context.rows('item')),
      numberField(item, 'quantity', label('quantity'), { min: 1, fallback: 1 }),
    ];
  }
  const pool = place as unknown as Place<EntryWith<'from'>>;
  return [
    numberField(pool, 'choose', label('choose'), { min: 1, fallback: 1 }),
    manyField(pool, 'from', label('fromThese'), context.rows('item')),
  ];
}
