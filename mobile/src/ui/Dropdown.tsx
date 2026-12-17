import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useAppearance } from './appearance';
import { Icon } from './Icon';

/** A titled group with its count. Which one is open is the caller's to keep. */
export function Dropdown({
  title,
  count = 0,
  note,
  open,
  toggle,
  aside,
  children,
}: {
  title: string;
  count?: number;
  /** Words in the closed row where a bare count says too little. */
  note?: string;
  open: boolean;
  toggle: () => void;
  /** Controls of its own in the closed row, beside the title. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { palette } = useAppearance();
  // Room for a short title on one line at any text size; the aside wraps instead.
  const titleWidth = 58 * useWindowDimensions().fontScale;
  let chevron = 'expand_more';
  if (open) chevron = 'expand_less';
  return (
    <View style={[styles.group, { borderColor: palette.line }]}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          style={[styles.named, { minWidth: titleWidth }]}
          onPress={toggle}
        >
          <Text style={[styles.title, { color: palette.text }]}>{title}</Text>
          {count > 0 && <Text style={[styles.count, { color: palette.muted }]}>{count}</Text>}
          {note !== undefined && (
            <Text style={[styles.count, { color: palette.muted }]}>{note}</Text>
          )}
        </Pressable>
        {aside}
        <Pressable
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={styles.chevron}
          onPress={toggle}
        >
          <Icon name={chevron} color={palette.muted} />
        </Pressable>
      </View>
      {open && <View style={styles.body}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderWidth: 1, borderRadius: 12 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 12,
  },
  named: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  chevron: { minHeight: 48, justifyContent: 'center', paddingRight: 12 },
  title: { flex: 1, fontSize: 16, fontWeight: '500' },
  count: { fontSize: 14, fontVariant: ['tabular-nums'] },
  body: { paddingHorizontal: 12, paddingBottom: 8 },
});
