import { Pressable, StyleSheet, Text } from 'react-native';

import { useAppearance } from './appearance';

/** A pill button: filled for the action a sheet is asking for, outlined for an
 *  equal choice, text for the way out. */
export function Button({
  text,
  label,
  tone = 'text',
  onPress,
}: {
  text: string;
  label?: string;
  tone?: 'filled' | 'outlined' | 'text';
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  const faces = {
    filled: { background: palette.primary, border: palette.primary, ink: palette.onPrimary },
    outlined: { background: 'transparent', border: palette.line, ink: palette.primary },
    text: { background: 'transparent', border: 'transparent', ink: palette.primary },
  };
  const face = faces[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.button, { backgroundColor: face.background, borderColor: face.border }]}
      onPress={onPress}
    >
      <Text style={[styles.text, { color: face.ink }]}>{text}</Text>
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
  text: { fontSize: 14, fontWeight: '500', textAlign: 'center' },
});
