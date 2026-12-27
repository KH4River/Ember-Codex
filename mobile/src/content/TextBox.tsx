import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useAppearance } from '../ui/appearance';

/** The alpha that tells an example from something typed. */
const FAINT = '99';

/** A labelled box. While it has the keyboard it shows what was typed, so a
 *  number can be written one character at a time. */
export function TextBox({
  label,
  value,
  change,
  numeric = false,
  multiline = false,
  required = false,
  placeholder,
}: {
  label: string;
  value: string;
  change: (raw: string) => void;
  numeric?: boolean;
  multiline?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const { palette } = useAppearance();
  const [typed, setTyped] = useState<string | null>(null);
  let keyboard: 'default' | 'numeric' = 'default';
  if (numeric) keyboard = 'numeric';

  return (
    <View style={[styles.box, { borderColor: palette.line }]}>
      <Text style={[styles.caption, { color: palette.muted }]}>
        {label}
        {required && ' *'}
      </Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboard}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={palette.muted + FAINT}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        style={[styles.input, multiline && styles.tall, { color: palette.text }]}
        value={typed ?? value}
        onChangeText={(raw) => {
          setTyped(raw);
          change(raw);
        }}
        onBlur={() => setTyped(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingTop: 6 },
  caption: { fontSize: 12 },
  input: { minHeight: 40, padding: 0, fontSize: 16 },
  tall: { minHeight: 72, textAlignVertical: 'top' },
});
