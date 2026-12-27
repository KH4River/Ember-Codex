import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

const SMALL = [
  { screen: 'library', label: 'nav.library', icon: 'library_books' },
  { screen: 'content', label: 'authoring.title', icon: 'construction' },
  { screen: 'settings', label: 'settings.title', icon: 'settings' },
] as const;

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
        style={[styles.door, { backgroundColor: palette.card, borderColor: palette.line }]}
        onPress={() => go({ name: 'create' })}
      >
        <Icon name="person_add" color={palette.primary} size={48} />
        <Text style={[styles.doorTitle, { color: palette.text }]}>{t('mobile.create')}</Text>
        <Text style={[styles.hint, { color: palette.muted }]}>{t('mobile.createHint')}</Text>
      </Pressable>
      <View style={styles.smalls}>
        {SMALL.map(({ screen, label, icon }) => (
          <Pressable
            key={screen}
            accessibilityRole="button"
            style={[styles.small, { backgroundColor: palette.card, borderColor: palette.line }]}
            onPress={() => go({ name: screen })}
          >
            <Icon name={icon} color={palette.primary} />
            <Text style={{ color: palette.text }}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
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
  smalls: { flexDirection: 'row', gap: 12 },
  small: {
    flex: 1,
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
});
