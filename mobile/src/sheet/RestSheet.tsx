import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { RollFlow } from '../../../shared/characters/rollFlow';
import { maxHitDice } from '../../../shared/characters/sheetViews';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Stepper } from './parts';

/** A short rest asks how many hit dice to spend; a long rest only for a yes. */
export function RestSheet({
  rest,
  sheet,
  flow,
  close,
}: {
  rest: 'short' | 'long';
  sheet: SheetData;
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  const [dice, setDice] = useState(0);
  const short = rest === 'short';

  function confirm() {
    close();
    if (short) {
      flow.shortRest(dice);
    } else {
      flow.longRest();
    }
  }

  return (
    <>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t(short ? 'sheet.shortRest' : 'sheet.longRest')}
      </Text>
      {short && (
        <View style={styles.dice}>
          <Text style={[styles.words, { color: palette.text }]}>{t('mobile.hitDiceToSpend')}</Text>
          <Stepper value={dice} min={0} max={maxHitDice(sheet)} change={setDice} />
        </View>
      )}
      {!short && <Text style={{ color: palette.muted }}>{t('mobile.longRestHint')}</Text>}
      <View style={styles.row}>
        <Button text={t('sheet.cancel')} onPress={close} />
        <Button tone="filled" text={t('mobile.rest')} onPress={confirm} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: '500' },
  dice: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  words: { flex: 1, fontSize: 15 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
