import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { customItems, itemGroups, itemType } from '../../../shared/characters/homebrewList';
import type { PackItem } from '../../../shared/models/ContentPack';
import { database } from '../data/opSqlite';
import { Line } from '../sheet/parts';
import { useAppearance } from '../ui/appearance';
import { BottomSheet } from '../ui/Sheet';

/** Every item the player has written, by type; pressing one previews it. */
export function Items() {
  const { palette, t } = useAppearance();
  const [items, setItems] = useState<PackItem[]>([]);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PackItem | null>(null);

  useEffect(() => {
    customItems(database.api).then(setItems);
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('homebrew.items')}
      </Text>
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
    </ScrollView>
  );
}

function Preview({ item }: { item: PackItem }) {
  const { palette, t } = useAppearance();
  let kind = t(itemType(item).label);
  if (item.isMagicalItem) kind = `${kind} · ${t('homebrew.itemForm.magical')}`;
  return (
    <>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.text }]}>
        {item.name}
      </Text>
      <Text style={{ color: palette.muted }}>{kind}</Text>
      <Line name={t('homebrew.itemForm.weight')} value={String(item.weight)} />
      <Line name={t('homebrew.itemForm.cost')} value={String(item.costCp)} />
      <Text style={{ color: palette.text }}>{item.description}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  heading: { fontSize: 15, fontWeight: '500' },
});
