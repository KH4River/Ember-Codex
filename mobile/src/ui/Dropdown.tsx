import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppearance } from './appearance';
import { Icon } from './Icon';

/** A titled group with its count. Which one is open is the caller's to keep. */
export function Dropdown({
  title,
  count,
  open,
  toggle,
  children,
}: {
  title: string;
  count: number;
  open: boolean;
  toggle: () => void;
  children: ReactNode;
}) {
  const { palette } = useAppearance();
  let chevron = 'expand_more';
  if (open) chevron = 'expand_less';
  return (
    <View style={[styles.group, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.head}
        onPress={toggle}
      >
        <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
        {count > 0 && <Text style={[styles.count, { color: palette.muted }]}>{count}</Text>}
        <Icon name={chevron} color={palette.muted} />
      </Pressable>
      {open && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderWidth: 1, borderRadius: 12 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  title: { flex: 1, fontSize: 16, fontWeight: '500' },
  count: { fontSize: 14, fontVariant: ['tabular-nums'] },
  body: { paddingHorizontal: 12, paddingBottom: 8 },
});
