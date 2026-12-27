import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { narrowText, searchOptions } from '../../../shared/authoring/form';
import { useAppearance } from './appearance';
import { Icon } from './Icon';
import { SearchField } from './SearchField';
import { BottomSheet } from './Sheet';

export interface PickOption {
  value: string;
  label: string;
  /** What a search matches, where the label says more than the name. */
  name?: string;
  disabled?: boolean;
  /** A line under the label saying what the choice does. */
  hint?: string;
}

/** One line of a single choice: a filled row is the pick, with no mark beside it. */
export function OptionRow({
  label,
  hint,
  selected,
  disabled = false,
  role = 'radio',
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  disabled?: boolean;
  /** A checkbox where several can be picked. */
  role?: 'radio' | 'checkbox';
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  let face = { backgroundColor: 'transparent', borderColor: palette.line };
  let ink = palette.text;
  let hintInk = palette.muted;
  if (selected) {
    face = { backgroundColor: palette.selected, borderColor: palette.selected };
    ink = palette.onSelected;
    hintInk = palette.onSelected;
  }
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      style={[styles.option, face, disabled && styles.disabled]}
      onPress={onPress}
    >
      <Text style={[styles.text, { color: ink }]}>{label}</Text>
      {hint !== undefined && <Text style={{ color: hintInk }}>{hint}</Text>}
    </Pressable>
  );
}

/** A labelled field that opens a sheet of its choices. */
export function PickField({
  label,
  value,
  options,
  choose,
  searchable = false,
  disabled = false,
}: {
  label: string;
  value: string;
  options: PickOption[];
  choose: (value: string) => void;
  /** For lists long enough to need a search above them. */
  searchable?: boolean;
  disabled?: boolean;
}) {
  const { palette, translate } = useAppearance();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = options.find((option) => option.value === value);
  let shown = options;
  let narrow: string | null = null;
  if (searchable) {
    const results = searchOptions(options, query);
    shown = results.shown;
    narrow = narrowText(results, query, translate);
  }

  function close() {
    setOpen(false);
    setQuery('');
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        style={[styles.field, { borderColor: palette.line }, disabled && styles.disabled]}
        onPress={() => setOpen(true)}
      >
        <View style={styles.words}>
          <Text style={[styles.caption, { color: palette.muted }]}>{label}</Text>
          <Text style={[styles.label, { color: palette.text }]}>{chosen?.label ?? value}</Text>
        </View>
        <Icon name="expand_more" color={palette.muted} />
      </Pressable>
      <BottomSheet visible={open} onClose={close}>
        <Text style={[styles.caption, { color: palette.muted }]}>{label}</Text>
        {searchable && <SearchField value={query} change={setQuery} />}
        {shown.map((option) => (
          <OptionRow
            key={option.value}
            label={option.label}
            hint={option.hint}
            selected={option.value === value}
            disabled={option.disabled}
            onPress={() => {
              close();
              choose(option.value);
            }}
          />
        ))}
        {narrow !== null && <Text style={{ color: palette.muted }}>{narrow}</Text>}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 8,
  },
  words: { flex: 1 },
  caption: { fontSize: 12 },
  option: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderRadius: 12 },
  label: { flex: 1, fontSize: 16 },
  text: { fontSize: 16 },
  disabled: { opacity: 0.4 },
});
