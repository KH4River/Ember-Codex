import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { customItems, itemGroups, itemPreview } from '../../../shared/characters/homebrewList';
import type { PackItem } from '../../../shared/models/ContentPack';
import { database } from '../data/opSqlite';
import { ItemForm } from '../items/ItemForm';
import { Line } from '../sheet/parts';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { BottomSheet } from '../ui/Sheet';

/** Every item the player has written, by type; pressing one previews it. */
export function Items() {
  const { palette, t } = useAppearance();
  const [items, setItems] = useState<PackItem[]>([]);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PackItem | null>(null);
  const [making, setMaking] = useState(false);
  const [saved, setSaved] = useState(false);

  const read = useCallback(() => customItems(database.api).then(setItems), []);

  useEffect(() => {
    read();
  }, [read]);

  function created() {
    setSaved(true);
    read();
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('homebrew.items')}
      </Text>
      <Button tone="filled" text={t('homebrew.newItem')} onPress={() => setMaking(true)} />
      {saved && (
        <Text accessibilityLiveRegion="polite" style={{ color: palette.text }}>
          {t('homebrew.saved')}
        </Text>
      )}
      <TextInput
        accessibilityLabel={t('creation.equipment.searchLabel')}
        placeholder={t('creation.equipment.search')}
        placeholderTextColor={palette.muted}
        cursorColor={palette.primary}
        style={[styles.field, { color: palette.text, borderColor: palette.line }]}
        value={query}
        onChangeText={setQuery}
      />
      {itemGroups(items, query).map((group) => (
        <View key={group.type}>
          <Text style={[styles.heading, { color: palette.primary }]}>
            {t(group.label)} ({group.items.length})
          </Text>
          {group.items.map((item) => (
            <Line key={item.key} name={item.name} press={() => setPicked(item)} />
          ))}
        </View>
      ))}
      <BottomSheet visible={picked !== null} onClose={() => setPicked(null)}>
        {picked !== null && <Preview item={picked} />}
      </BottomSheet>
      {making && <ItemForm close={() => setMaking(false)} created={created} />}
    </ScrollView>
  );
}

function Preview({ item }: { item: PackItem }) {
  const { palette, translate } = useAppearance();
  const preview = itemPreview(item, translate);
  return (
    <>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>
        {preview.name}
      </Text>
      <Text style={{ color: palette.muted }}>{preview.kind}</Text>
      {preview.rows.map((row) => (
        <Line key={row.label} name={row.label} value={row.value} />
      ))}
      <Text style={{ color: palette.text }}>{preview.text}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  heading: { fontSize: 16, fontWeight: '500' },
});
