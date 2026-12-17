import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { useAppearance } from '../ui/appearance';

export function Card({ children }: { children: ReactNode }) {
  const { palette } = useAppearance();
  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}>
      {children}
    </View>
  );
}

export function Heading({ text }: { text: string }) {
  const { palette } = useAppearance();
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>
      {text}
    </Text>
  );
}

export function Hint({ text }: { text: string }) {
  const { palette } = useAppearance();
  return <Text style={{ color: palette.muted }}>{text}</Text>;
}

/** Two choices side by side, one of them on. */
export function TwoWay<Value extends string>({
  options,
  value,
  choose,
}: {
  options: readonly { value: Value; label: string; disabled?: boolean }[];
  value: Value;
  choose: (value: Value) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" style={styles.pair}>
      {options.map((option) => (
        <Side
          key={option.value}
          label={option.label}
          on={option.value === value}
          disabled={option.disabled === true}
          onPress={() => choose(option.value)}
        />
      ))}
    </View>
  );
}

function Side({
  label,
  on,
  disabled,
  onPress,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { palette } = useAppearance();
  let face = { backgroundColor: 'transparent', borderColor: palette.line };
  let ink = palette.text;
  if (on) {
    face = { backgroundColor: palette.selected, borderColor: palette.primary };
    ink = palette.onSelected;
  }
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      style={[styles.side, face, disabled && styles.disabled]}
      onPress={onPress}
    >
      <Text style={[styles.sideText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

export function SwitchRow({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
}) {
  const { palette } = useAppearance();
  let thumb = palette.muted;
  if (value) {
    thumb = palette.primary;
  }
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        trackColor={{ false: palette.line, true: palette.selected }}
        thumbColor={thumb}
        value={value}
        onValueChange={change}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 12, borderWidth: 1, borderRadius: 12 },
  heading: { fontSize: 16, fontWeight: '500' },
  pair: { flexDirection: 'row', gap: 8 },
  side: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderWidth: 1,
    borderRadius: 8,
  },
  sideText: { fontSize: 15, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, fontSize: 16 },
});
