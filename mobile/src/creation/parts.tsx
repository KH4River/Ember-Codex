import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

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

/** A line that is ticked or not. Its rules text, when it has one, opens on
 *  request; with no press it is only read. */
export function TickRow({
  label,
  note = null,
  text = null,
  checked,
  disabled = false,
  press,
}: {
  label: string;
  note?: string | null;
  text?: string | null;
  checked: boolean;
  disabled?: boolean;
  press?: () => void;
}) {
  const { palette, t } = useAppearance();
  const [expanded, setExpanded] = useState(false);
  let box = 'check_box_outline_blank';
  let ink = palette.muted;
  if (checked) {
    box = 'check_box';
    ink = palette.primary;
  }
  return (
    <View>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked, disabled }}
          disabled={disabled || press === undefined}
          style={[styles.tick, disabled && styles.disabled]}
          onPress={press}
        >
          {press !== undefined && <Icon name={box} color={ink} />}
          <View style={styles.label}>
            <Text style={{ color: palette.text }}>{label}</Text>
            {note !== null && <Hint text={note} />}
          </View>
        </Pressable>
        {text !== null && text !== '' && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={t('creation.grants.explain', { name: label })}
            style={styles.more}
            onPress={() => setExpanded(!expanded)}
          >
            <Icon name="info" color={palette.muted} />
          </Pressable>
        )}
      </View>
      {expanded && <Text style={{ color: palette.text }}>{text}</Text>}
    </View>
  );
}

export function TextField({
  label,
  value,
  change,
  multiline = false,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  multiline?: boolean;
}) {
  const { palette } = useAppearance();
  return (
    <View>
      <Hint text={label} />
      <TextInput
        accessibilityLabel={label}
        style={[
          styles.field,
          multiline && styles.tall,
          { borderColor: palette.line, color: palette.text },
        ]}
        multiline={multiline}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        value={value}
        onChangeText={change}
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
  sideText: { fontSize: 14, textAlign: 'center' },
  disabled: { opacity: 0.4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, fontSize: 16 },
  tick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  more: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  tall: { minHeight: 120, textAlignVertical: 'top' },
});
