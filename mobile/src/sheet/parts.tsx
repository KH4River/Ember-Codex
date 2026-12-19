import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

/** A name with its value, pressable when it opens or rolls something. */
export function Line({
  name,
  detail,
  value,
  label,
  press,
  accent = false,
  children,
}: {
  name: string;
  detail?: string;
  value?: string;
  label?: string;
  press?: () => void;
  /** Sets the line apart from the ones around it. */
  accent?: boolean;
  children?: ReactNode;
}) {
  const { palette } = useAppearance();
  let ink = palette.text;
  if (accent) ink = palette.primary;
  return (
    <View style={[styles.line, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole={press && 'button'}
        accessibilityLabel={label}
        disabled={press === undefined}
        style={styles.words}
        onPress={press}
      >
        <View style={styles.names}>
          <Text style={[styles.name, { color: ink }]}>{name}</Text>
          {detail !== undefined && detail !== '' && (
            <Text style={[styles.detail, { color: palette.muted }]}>{detail}</Text>
          )}
        </View>
        {value !== undefined && <Text style={[styles.value, { color: ink }]}>{value}</Text>}
      </Pressable>
      {Boolean(children) && <View style={styles.buttons}>{children}</View>}
    </View>
  );
}

/** A count with a button either side of it. */
export function Stepper({
  value,
  min,
  max,
  change,
}: {
  value: number;
  min: number;
  max: number;
  change: (next: number) => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.stepper}>
      <Button
        tone="tonal"
        text="−"
        label={t('mobile.less')}
        disabled={value <= min}
        onPress={() => change(value - 1)}
      />
      <Text style={[styles.value, { color: palette.text }]}>{value}</Text>
      <Button
        tone="tonal"
        text="+"
        label={t('mobile.more')}
        disabled={value >= max}
        onPress={() => change(value + 1)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    gap: 8,
    paddingVertical: 4,
    borderTopWidth: 1,
  },
  words: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  /** Under the words, so a long description keeps the whole line's width. */
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 4 },
  names: { flex: 1, paddingVertical: 4 },
  name: { fontSize: 15 },
  detail: { fontSize: 13 },
  value: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
