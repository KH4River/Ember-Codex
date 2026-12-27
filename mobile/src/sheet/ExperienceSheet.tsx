import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { changeExperience, experienceAmount } from '../../../shared/characters/sheetProfile';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

/** Adds experience points to the total, or takes them away. */
export function ExperienceSheet({ store, close }: { store: SheetStore; close: () => void }) {
  const { palette, t } = useAppearance();
  const [text, setText] = useState('');
  const amount = experienceAmount(text);

  function change(sign: 1 | -1) {
    if (amount === null) return;
    store.update((past) => changeExperience(past, sign * amount));
    close();
  }

  return (
    <>
      <TextInput
        accessibilityLabel={t('sheet.xpAmount')}
        placeholder={t('sheet.xpAmount')}
        placeholderTextColor={palette.muted}
        keyboardType="number-pad"
        maxLength={6}
        style={[styles.field, { color: palette.text, borderColor: palette.line }]}
        value={text}
        onChangeText={setText}
      />
      <View style={styles.row}>
        <Button text={t('sheet.xpRemove')} disabled={amount === null} onPress={() => change(-1)} />
        <Button
          tone="filled"
          text={t('sheet.xpAdd')}
          disabled={amount === null}
          onPress={() => change(1)}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
