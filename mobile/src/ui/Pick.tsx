import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { matchesName } from '../../../shared/characters/listRows';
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

/** One line of a single choice: the name and a radio mark. */
export function OptionRow({
  label,
  hint,
  selected,
  disabled = false,
  onPress,
}: {
  label: string;
  hint?: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  let mark = 'radio_button_unchecked';
  let ink = palette.muted;
  if (selected) {
    mark = 'radio_button_checked';
    ink = palette.primary;
  }
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      style={[styles.option, disabled && styles.disabled]}
      onPress={onPress}
    >
      <View style={styles.words}>
        <Text style={[styles.text, { color: palette.text }]}>{label}</Text>
        {hint !== undefined && <Text style={{ color: palette.muted }}>{hint}</Text>}
      </View>
      <Icon name={mark} color={ink} />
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
}: {
  label: string;
  value: string;
  options: PickOption[];
  choose: (value: string) => void;
  /** For lists long enough to need a search above them. */
  searchable?: boolean;
}) {
  const { palette } = useAppearance();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const chosen = options.find((option) => option.value === value);
  const shown = options.filter((option) => matchesName(option.name ?? option.label, query));

  function close() {
    setOpen(false);
    setQuery('');
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        style={[styles.field, { borderColor: palette.line }]}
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
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, fontSize: 16 },
  text: { fontSize: 16 },
  disabled: { opacity: 0.4 },
});
