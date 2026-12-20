import { useState } from 'react';
import { Modal, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  equipmentView,
  stepItem,
  type EquipmentInputs,
  type EquipmentResult,
  type ItemGroup,
  type ItemRow,
} from '../../../shared/characters/creationEquipment';
import type { ItemType } from '../../../shared/characters/homebrewList';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Hint } from './parts';

/** Everything that can be bought, on a screen of its own: one type at a time, or
 *  every match of a search. */
export function ItemShop({
  inputs,
  warning,
  apply,
  done,
}: {
  inputs: EquipmentInputs;
  warning: string | null;
  apply: (result: EquipmentResult) => void;
  done: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { top, bottom } = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ItemType>('weapon');
  const view = equipmentView(inputs, query, translate);
  let shown = view.groups;
  if (!view.searching) {
    shown = view.groups.filter((group) => group.type === chosen);
  }
  const sections = shown.map((group) => ({ ...group, data: group.rows }));

  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent onRequestClose={done}>
      <View
        style={[
          styles.screen,
          { backgroundColor: palette.surface, paddingTop: top, paddingBottom: bottom },
        ]}
      >
        <View style={styles.top}>
          <View style={styles.head}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
              {t('creation.equipment.buyItems')}
            </Text>
            <Text style={[styles.number, { color: palette.text }]}>
              {t('creation.equipment.left', { gold: view.gold })}
            </Text>
          </View>
          <TextInput
            accessibilityLabel={t('creation.equipment.searchLabel')}
            placeholder={t('creation.equipment.search')}
            placeholderTextColor={palette.muted}
            cursorColor={palette.primary}
            selectionHandleColor={palette.primary}
            autoCorrect={false}
            style={[styles.field, { color: palette.text, borderColor: palette.line }]}
            value={query}
            onChangeText={setQuery}
          />
          {!view.searching && (
            <Categories groups={view.groups} chosen={chosen} choose={setChosen} />
          )}
        </View>
        <SectionList
          key={chosen}
          sections={sections}
          keyExtractor={(row) => row.ref}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          renderSectionHeader={({ section }) => {
            if (!view.searching) {
              return null;
            }
            return (
              <Text
                accessibilityRole="header"
                style={[styles.group, { color: palette.text, backgroundColor: palette.surface }]}
              >
                {section.label}
              </Text>
            );
          }}
          renderItem={({ item }) => (
            <Line
              row={item}
              step={(delta) => apply(stepItem(inputs, item.ref, delta, translate))}
            />
          )}
          ListEmptyComponent={<NoMatches searching={view.searching} query={query} />}
        />
        <View style={styles.foot}>
          {warning !== null && (
            <Text accessibilityRole="alert" style={{ color: palette.error }}>
              {warning}
            </Text>
          )}
          <Button tone="filled" large text={t('mobile.done')} onPress={done} />
        </View>
      </View>
    </Modal>
  );
}

/** A type with nothing in it is just empty; only a search says so. */
function NoMatches({ searching, query }: { searching: boolean; query: string }) {
  const { t } = useAppearance();
  if (!searching) {
    return null;
  }
  return <Hint text={t('creation.equipment.noMatches', { filter: query })} />;
}

function Categories({
  groups,
  chosen,
  choose,
}: {
  groups: ItemGroup[];
  chosen: ItemType;
  choose: (type: ItemType) => void;
}) {
  const { palette } = useAppearance();
  return (
    <View accessibilityRole="radiogroup" style={styles.chips}>
      {groups.map((group) => {
        const on = group.type === chosen;
        let face = { backgroundColor: 'transparent', borderColor: palette.line };
        let ink = palette.text;
        if (on) {
          face = { backgroundColor: palette.selected, borderColor: palette.primary };
          ink = palette.onSelected;
        }
        return (
          <Pressable
            key={group.type}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.chip, face]}
            onPress={() => choose(group.type)}
          >
            <Text style={[styles.chipText, { color: ink }]}>{group.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Line({ row, step }: { row: ItemRow; step: (delta: number) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={[styles.line, { borderColor: palette.line }]}>
      <View style={styles.words}>
        <Text style={[styles.name, { color: palette.text }]}>{row.name}</Text>
        <Hint text={row.detail} />
      </View>
      <Button
        tone="outlined"
        text="−"
        label={`${t('mobile.less')}: ${row.name}`}
        disabled={!row.removable}
        onPress={() => step(-1)}
      />
      <Text style={[styles.number, { color: palette.text }]}>{row.quantity}</Text>
      <Button
        tone="outlined"
        text="+"
        label={`${t('mobile.more')}: ${row.name}`}
        onPress={() => step(1)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 },
  title: { flex: 1, fontSize: 20 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  chip: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderRadius: 999,
  },
  chipText: { fontSize: 13 },
  list: { paddingHorizontal: 16 },
  group: { fontSize: 16, fontWeight: '500', paddingVertical: 8 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    paddingVertical: 4,
    borderTopWidth: 1,
  },
  words: { flex: 1 },
  name: { fontSize: 16 },
  number: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  foot: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
});
