import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { COIN_KINDS, coinsOf, gainCoins, spendCoins } from '../../../shared/characters/coins';
import type { SheetStore } from '../../../shared/characters/sheetStore';
import type { CoinKind } from '../../../shared/models/Character';
import type { SheetData } from '../../../shared/models/Sheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';

/** What is held of each coin, and paying or receiving one kind of them. */
export function CoinSheet({
  sheet,
  store,
  close,
}: {
  sheet: SheetData;
  store: SheetStore;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  const [kind, setKind] = useState<CoinKind>('gp');
  const [amount, setAmount] = useState('');
  const [short, setShort] = useState(false);
  const coins = coinsOf(sheet.character);
  const count = Number(amount);
  const valid = Number.isInteger(count) && count > 0;

  function spend() {
    if (spendCoins(sheet, kind, count) === null) {
      setShort(true);
      return;
    }
    store.update((past) => spendCoins(past, kind, count) ?? past);
    close();
  }

  function gain() {
    store.update((past) => gainCoins(past, kind, count));
    close();
  }

  return (
    <>
      <View style={styles.kinds}>
        {COIN_KINDS.map((each) => (
          <Button
            key={each}
            tone={each === kind ? 'filled' : 'outlined'}
            text={`${t(`mobile.coin.${each}`)}  ${coins[each]}`}
            onPress={() => {
              setKind(each);
              setShort(false);
            }}
          />
        ))}
      </View>
      <TextInput
        accessibilityLabel={t('mobile.amount')}
        placeholder={t('mobile.amount')}
        placeholderTextColor={palette.muted}
        keyboardType="number-pad"
        maxLength={6}
        style={[styles.field, { color: palette.text, borderColor: palette.line }]}
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          setShort(false);
        }}
      />
      {short && (
        <Text accessibilityRole="alert" style={{ color: palette.error }}>
          {t('mobile.notEnoughCoins')}
        </Text>
      )}
      <View style={styles.answers}>
        <Button text={t('sheet.cancel')} onPress={close} />
        <Button tone="outlined" text={t('mobile.gain')} disabled={!valid} onPress={gain} />
        <Button tone="filled" text={t('mobile.spend')} disabled={!valid} onPress={spend} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 18 },
  answers: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
});
