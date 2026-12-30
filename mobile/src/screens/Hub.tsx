import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HOME_DOORS, HOME_PLACES } from '../../../shared/navigation/destinations';
import { PLACE_OF, type Place } from '../navigation/stack';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';

export function Hub({ go }: { go: (place: Place) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={[styles.brand, { color: palette.text }]}>
        Ember Codex
      </Text>
      {HOME_DOORS.map(({ id, label, hint, icon }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          style={[styles.door, { backgroundColor: palette.card, borderColor: palette.line }]}
          onPress={() => go({ name: PLACE_OF[id] })}
        >
          <Icon name={icon} color={palette.primary} size={48} />
          <Text style={[styles.doorTitle, { color: palette.text }]}>{t(label)}</Text>
          <Text style={[styles.hint, { color: palette.muted }]}>{t(hint)}</Text>
        </Pressable>
      ))}
      <View style={styles.smalls}>
        {HOME_PLACES.map(({ id, label, icon }) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            style={[styles.small, { backgroundColor: palette.card, borderColor: palette.line }]}
            onPress={() => go({ name: PLACE_OF[id] })}
          >
            <Icon name={icon} color={palette.primary} />
            <Text style={[styles.smallText, { color: palette.text }]}>{t(label)}</Text>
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
  smalls: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  small: {
    flexBasis: '45%',
    flexGrow: 1,
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
  },
  smallText: { textAlign: 'center' },
});
