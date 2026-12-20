import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ItemEdit } from '../../../shared/characters/itemDraft';
import type { ItemAdd, ItemField, ItemRow } from '../../../shared/characters/itemFields';
import { SwitchRow } from '../creation/parts';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { PickField } from '../ui/Pick';

export type Edit = (change: ItemEdit) => void;

type TypedField = Extract<ItemField, { kind: 'text' | 'number' }>;
type ManyField = Extract<ItemField, { kind: 'many' }>;

/** Short fields sit two to a line; the rest take the whole of it. */
export function Fields({ fields, edit }: { fields: ItemField[]; edit: Edit }) {
  if (fields.length === 0) return null;
  return (
    <View style={styles.grid}>
      {fields.map((field) => (
        <View key={field.label} style={[styles.short, isLong(field) && styles.long]}>
          <Field field={field} edit={edit} />
        </View>
      ))}
    </View>
  );
}

function isLong(field: ItemField): boolean {
  return field.wide === true || field.kind === 'toggle' || field.kind === 'many';
}

export function Field({ field, edit }: { field: ItemField; edit: Edit }) {
  if (field.kind === 'toggle') {
    return (
      <SwitchRow label={field.label} value={field.value} change={(on) => edit(field.change(on))} />
    );
  }
  if (field.kind === 'choice') {
    return (
      <PickField
        label={field.label}
        value={field.value}
        options={field.options}
        choose={(value) => edit(field.change(value))}
      />
    );
  }
  if (field.kind === 'many') {
    return <Chips field={field} edit={edit} />;
  }
  return <Typed field={field} edit={edit} />;
}

/** While the box has the keyboard it shows what was typed, so a number can be
 *  written one character at a time. */
function Typed({ field, edit }: { field: TypedField; edit: Edit }) {
  const { palette } = useAppearance();
  const [typed, setTyped] = useState<string | null>(null);
  let keyboard: 'default' | 'numeric' = 'default';
  if (field.kind === 'number') keyboard = 'numeric';
  let multiline = false;
  let placeholder: string | undefined;
  if (field.kind === 'text') {
    multiline = field.multiline === true;
    placeholder = field.placeholder;
  }

  function change(raw: string) {
    setTyped(raw);
    edit(field.change(raw));
  }

  return (
    <View style={[styles.box, { borderColor: palette.line }]}>
      <Text style={[styles.caption, { color: palette.muted }]}>{field.label}</Text>
      <TextInput
        accessibilityLabel={field.label}
        keyboardType={keyboard}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={palette.muted}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        style={[styles.input, multiline && styles.tall, { color: palette.text }]}
        value={typed ?? field.value}
        onChangeText={change}
        onBlur={() => setTyped(null)}
      />
    </View>
  );
}

/** Any number of a fixed set of choices. */
function Chips({ field, edit }: { field: ManyField; edit: Edit }) {
  const { palette } = useAppearance();

  function press(value: string) {
    let next = [...field.value, value];
    if (field.value.includes(value)) {
      next = field.value.filter((each) => each !== value);
    }
    edit(field.change(next));
  }

  return (
    <View>
      <Text style={[styles.caption, { color: palette.muted }]}>{field.label}</Text>
      <View style={styles.wrap}>
        {field.options.map((option) => {
          const on = field.value.includes(option.value);
          let ink = palette.muted;
          if (on) ink = palette.onSelected;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={[
                styles.chip,
                { borderColor: palette.line },
                on && { backgroundColor: palette.selected, borderColor: palette.selected },
              ]}
              onPress={() => press(option.value)}
            >
              <Text style={{ color: ink }}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Adds({ adds, edit }: { adds: ItemAdd[]; edit: Edit }) {
  if (adds.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {adds.map((add) => (
        <Button key={add.label} text={add.label} onPress={() => edit(add.edit)} />
      ))}
    </View>
  );
}

/** One added row, its title when it has one, and whatever hangs under it. */
export function Row({ row, edit }: { row: ItemRow; edit: Edit }) {
  const { palette, t } = useAppearance();
  return (
    <View style={[styles.row, { borderColor: palette.line }]}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: palette.text }]}>{row.title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('homebrew.itemForm.remove')}
          style={styles.close}
          onPress={() => edit(row.remove)}
        >
          <Icon name="close" color={palette.muted} />
        </Pressable>
      </View>
      <Fields fields={row.fields} edit={edit} />
      <Adds adds={row.adds} edit={edit} />
      {row.rows.map((nested, index) => (
        <View key={index} style={styles.nested}>
          <Row row={nested} edit={edit} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  short: { flexBasis: '45%', flexGrow: 1 },
  long: { flexBasis: '100%' },
  box: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingTop: 6 },
  caption: { fontSize: 12 },
  input: { minHeight: 40, padding: 0, fontSize: 16 },
  tall: { minHeight: 72, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 999,
  },
  row: { borderTopWidth: 1, gap: 8, paddingBottom: 8 },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 14, fontWeight: '500' },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  nested: { paddingLeft: 16 },
});
