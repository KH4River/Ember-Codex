import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  spellSearch,
  type SpellFilter,
  type SpellRow,
  type SpellStepInputs,
} from '../../../shared/characters/creationSpells';
import { schoolLabel } from '../../../shared/i18n/vocabulary';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { SpellLine } from './SpellLine';

const EVERYTHING: SpellFilter = { query: '', levels: [], schools: [] };

/** Every level of the list on a screen of its own, narrowed by name, level and
 *  school. */
export function SpellSearch({
  inputs,
  warning,
  press,
  done,
}: {
  inputs: SpellStepInputs;
  warning: string | null;
  press: (row: SpellRow) => void;
  done: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  const { top, bottom } = useSafeAreaInsets();
  const [filter, setFilter] = useState(EVERYTHING);
  const view = spellSearch(inputs, filter);

  function levelName(level: number): string {
    if (level === 0) {
      return t('creation.spells.cantrip');
    }
    return t('creation.featureChoices.level', { level });
  }

  return (
    <Modal visible statusBarTranslucent navigationBarTranslucent onRequestClose={done}>
      <View
        style={[
          styles.screen,
          { backgroundColor: palette.surface, paddingTop: top, paddingBottom: bottom },
        ]}
      >
        <FlatList
          data={view.rows}
          keyExtractor={(row) => row.spell.ref}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.filters}>
              <TextInput
                accessibilityLabel={t('mobile.searchSpells')}
                placeholder={t('mobile.searchSpells')}
                placeholderTextColor={palette.muted}
                cursorColor={palette.primary}
                selectionHandleColor={palette.primary}
                autoCorrect={false}
                style={[styles.field, { color: palette.text, borderColor: palette.line }]}
                value={filter.query}
                onChangeText={(query) => setFilter({ ...filter, query })}
              />
              <Chips
                title={t('mobile.levelFilter')}
                values={view.levels}
                chosen={filter.levels}
                label={levelName}
                change={(levels) => setFilter({ ...filter, levels })}
              />
              <Chips
                title={t('mobile.schoolFilter')}
                values={view.schools}
                chosen={filter.schools}
                label={(school) => schoolLabel(school, translate)}
                change={(schools) => setFilter({ ...filter, schools })}
              />
            </View>
          }
          renderItem={({ item }) => <SpellLine row={item} press={() => press(item)} />}
        />
        <View style={styles.foot}>
          {warning !== null && (
            <Text accessibilityRole="alert" style={{ color: palette.error }}>
              {warning}
            </Text>
          )}
          <Button tone="filled" text={t('mobile.done')} onPress={done} />
        </View>
      </View>
    </Modal>
  );
}

/** A row of switches; none on means all of them. */
function Chips<Value extends string | number>({
  title,
  values,
  chosen,
  label,
  change,
}: {
  title: string;
  values: readonly Value[];
  chosen: readonly Value[];
  label: (value: Value) => string;
  change: (chosen: Value[]) => void;
}) {
  const { palette } = useAppearance();

  function toggle(value: Value) {
    if (chosen.includes(value)) {
      change(chosen.filter((entry) => entry !== value));
    } else {
      change([...chosen, value]);
    }
  }

  return (
    <View style={styles.chips}>
      <Text style={[styles.title, { color: palette.muted }]}>{title}</Text>
      {values.map((value) => {
        const on = chosen.includes(value);
        let face = { backgroundColor: 'transparent', borderColor: palette.line };
        let ink = palette.text;
        if (on) {
          face = { backgroundColor: palette.selected, borderColor: palette.primary };
          ink = palette.onSelected;
        }
        return (
          <Pressable
            key={value}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            style={[styles.chip, face]}
            onPress={() => toggle(value)}
          >
            <Text style={{ color: ink }}>{label(value)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { padding: 16 },
  filters: { gap: 8, paddingBottom: 8 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { fontSize: 13 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 999,
  },
  foot: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
});
