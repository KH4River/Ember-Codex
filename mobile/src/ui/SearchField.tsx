import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useAppearance } from './appearance';
import { Icon } from './Icon';

/** The box above a long list of names, with a way to empty it. */
export function SearchField({ value, change }: { value: string; change: (value: string) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={[styles.search, { borderColor: palette.primary }]}>
      <TextInput
        accessibilityLabel={t('list.searchNames')}
        placeholder={t('list.searchNames')}
        placeholderTextColor={palette.muted}
        cursorColor={palette.primary}
        selectionHandleColor={palette.primary}
        autoCorrect={false}
        style={[styles.field, { color: palette.text }]}
        value={value}
        onChangeText={change}
      />
      {value === '' && (
        <View style={styles.end}>
          <Icon name="search" color={palette.muted} />
        </View>
      )}
      {value !== '' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mobile.clear')}
          style={styles.end}
          onPress={() => change('')}
        >
          <Icon name="close" color={palette.muted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8 },
  field: { flex: 1, minHeight: 48, paddingHorizontal: 12, fontSize: 16 },
  end: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
