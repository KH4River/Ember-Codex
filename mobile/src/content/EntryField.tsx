import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  firstPicks,
  isLongList,
  narrowText,
  pickedOptions,
  pressOption,
  searchOptions,
  type FormField,
  type ManyField,
} from '../../../shared/authoring/form';
import { SwitchRow } from '../creation/parts';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { OptionRow, PickField } from '../ui/Pick';
import { SearchField } from '../ui/SearchField';
import { BottomSheet } from '../ui/Sheet';
import { useEditor } from './editor';
import { TextBox } from './TextBox';

/** Short fields sit two to a line; the rest take the whole of it. */
export function EntryFields({ fields }: { fields: FormField[] }) {
  if (fields.length === 0) return null;
  return (
    <View style={styles.grid}>
      {fields.map((field) => (
        <View key={field.key} style={[styles.short, isWide(field) && styles.long]}>
          <EntryField field={field} />
        </View>
      ))}
    </View>
  );
}

function isWide(field: FormField): boolean {
  if (field.kind === 'text' && field.multiline === true) return true;
  return field.wide === true || field.kind === 'toggle' || field.kind === 'many';
}

export function EntryField({ field }: { field: FormField }) {
  const { edit } = useEditor();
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
        searchable={isLongList(field)}
        choose={(value) => edit(field.change(value))}
      />
    );
  }
  if (field.kind === 'many') {
    if (isLongList(field)) return <Picks field={field} />;
    return <Chips field={field} />;
  }
  if (field.kind === 'number') {
    return (
      <TextBox
        label={field.label}
        numeric
        value={field.value}
        change={(raw) => edit(field.change(raw))}
      />
    );
  }
  return (
    <TextBox
      label={field.label}
      multiline={field.multiline}
      required={field.required}
      placeholder={field.placeholder}
      value={field.value}
      change={(raw) => edit(field.change(raw))}
    />
  );
}

/** Any number of a short set of choices, all in sight. */
function Chips({ field }: { field: ManyField }) {
  const { palette } = useAppearance();
  const { edit } = useEditor();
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
              onPress={() => edit(pressOption(field, option.value))}
            >
              <Text style={{ color: ink }}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The picks from a list too long to show, and the sheet that finds more. */
function Picks({ field }: { field: ManyField }) {
  const { palette, t } = useAppearance();
  const { edit } = useEditor();
  const [showsAll, setShowsAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const picked = pickedOptions(field);
  let shown = firstPicks(picked);
  if (showsAll) shown = picked;
  return (
    <View style={styles.picks}>
      <Text style={[styles.caption, { color: palette.muted }]}>
        {field.label} ({picked.length})
      </Text>
      <View style={styles.wrap}>
        {shown.map(({ value, label }) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={t('authoring.removeNamed', { name: label })}
            style={[
              styles.chip,
              { backgroundColor: palette.selected, borderColor: palette.selected },
            ]}
            onPress={() => edit(pressOption(field, value))}
          >
            <Text style={{ color: palette.onSelected }}>{label}</Text>
            <Icon name="close" size={18} color={palette.onSelected} />
          </Pressable>
        ))}
      </View>
      {shown.length < picked.length && (
        <Button
          text={t('authoring.showAll', { count: picked.length })}
          onPress={() => setShowsAll(true)}
        />
      )}
      <Button
        tone="outlined"
        text={t('authoring.addTo', { field: field.label })}
        onPress={() => setAdding(true)}
      />
      <BottomSheet visible={adding} onClose={() => setAdding(false)}>
        <Finder field={field} />
        <Button tone="filled" text={t('authoring.done')} onPress={() => setAdding(false)} />
      </BottomSheet>
    </View>
  );
}

/** Stays open and keeps what was typed, so several can be added in a row. */
function Finder({ field }: { field: ManyField }) {
  const { palette, translate } = useAppearance();
  const { edit } = useEditor();
  const [query, setQuery] = useState('');
  const results = searchOptions(field.options, query);
  const narrow = narrowText(results, query, translate);
  return (
    <>
      <Text style={[styles.caption, { color: palette.muted }]}>{field.label}</Text>
      <SearchField value={query} change={setQuery} />
      {results.shown.map((option) => (
        <OptionRow
          key={option.value}
          role="checkbox"
          label={option.label}
          hint={option.hint}
          selected={field.value.includes(option.value)}
          onPress={() => edit(pressOption(field, option.value))}
        />
      ))}
      {narrow !== null && <Text style={{ color: palette.muted }}>{narrow}</Text>}
    </>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  short: { flexBasis: '45%', flexGrow: 1 },
  long: { flexBasis: '100%' },
  caption: { fontSize: 12 },
  picks: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 999,
  },
});
