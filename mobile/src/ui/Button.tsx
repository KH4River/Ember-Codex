import { Pressable, StyleSheet, Text } from 'react-native';

import { useAppearance } from './appearance';

/** A pill button: filled for the action a sheet is asking for, tonal for a row's
 *  own roll, outlined for an equal choice, heal for healing, text for the way
 *  out. */
export function Button({
  text,
  label,
  tone = 'text',
  disabled = false,
  large = false,
  onPress,
}: {
  text: string;
  label?: string;
  tone?: 'filled' | 'tonal' | 'outlined' | 'heal' | 'text';
  disabled?: boolean;
  /** For the presses that move through a flow. */
  large?: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  const faces = {
    filled: { background: palette.primary, border: palette.primary, ink: palette.onPrimary },
    tonal: { background: palette.selected, border: palette.selected, ink: palette.onSelected },
    outlined: { background: 'transparent', border: palette.line, ink: palette.primary },
    heal: { background: 'transparent', border: palette.heal, ink: palette.heal },
    text: { background: 'transparent', border: 'transparent', ink: palette.primary },
  };
  const face = faces[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={[
        styles.button,
        large && styles.large,
        { backgroundColor: face.background, borderColor: face.border },
        disabled && styles.disabled,
      ]}
      onPress={onPress}
    >
      <Text style={[styles.text, large && styles.largeText, { color: face.ink }]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 999,
  },
  large: { minHeight: 56 },
  largeText: { fontSize: 16 },
  disabled: { opacity: 0.4 },
  text: { fontSize: 14, fontWeight: '500', textAlign: 'center' },
});
