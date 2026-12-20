import { useEffect, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { createPacksStore, creditedPacks } from '../../../shared/packs/packsStore';
import { database } from '../data/opSqlite';
import { jsonFiles } from '../platform/jsonFiles';
import { useAppearance } from '../ui/appearance';

/** The app's attributions and those of each installed pack that declares one. */
export function Credits() {
  const { palette, locale, t } = useAppearance();
  const [store] = useState(() => createPacksStore(database.api, jsonFiles, () => locale));
  const { packs } = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
  }, [store]);

  const card = [styles.card, { backgroundColor: palette.card, borderColor: palette.line }];
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('settings.credits')}
      </Text>
      {creditedPacks(packs).map((pack) => (
        <View key={pack.slug} style={card}>
          <Text style={[styles.name, { color: palette.text }]}>{pack.name}</Text>
          {pack.license !== null && <Text style={{ color: palette.muted }}>{pack.license}</Text>}
          <Text selectable style={{ color: palette.text }}>
            {pack.attribution}
          </Text>
        </View>
      ))}
      <View style={card}>
        <Text style={{ color: palette.text }}>{t('settings.creditsSrd')}</Text>
      </View>
      <View style={card}>
        <Text style={{ color: palette.text }}>{t('settings.creditsTranslation')}</Text>
      </View>
      <View style={card}>
        <Text style={{ color: palette.text }}>{t('settings.creditsFont')}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  name: { fontSize: 16, fontWeight: '500' },
});
