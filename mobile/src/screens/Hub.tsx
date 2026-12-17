import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

export function Hub({ go }: { go: (place: Place) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={[styles.brand, { color: palette.text }]}>
        Ember Codex
      </Text>
      <Pressable
        accessibilityRole="button"
        style={[styles.door, { backgroundColor: palette.card, borderColor: palette.line }]}
        onPress={() => go({ name: 'characters' })}
      >
        <Icon name="play_arrow" color={palette.primary} size={48} />
        <Text style={[styles.doorTitle, { color: palette.text }]}>{t('mobile.play')}</Text>
        <Text style={[styles.hint, { color: palette.muted }]}>{t('mobile.playHint')}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        style={[styles.small, { backgroundColor: palette.card, borderColor: palette.line }]}
        onPress={() => go({ name: 'settings' })}
      >
        <Icon name="settings" color={palette.primary} />
        <Text style={{ color: palette.text }}>{t('settings.title')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, gap: 16 },
  brand: { fontSize: 22 },
  door: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
  },
  doorTitle: { fontSize: 24 },
  hint: { fontSize: 14 },
  small: {
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
});
