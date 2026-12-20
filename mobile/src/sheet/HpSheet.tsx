import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setTempHp, withHealing } from '../../../shared/characters/sheetHp';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { keypad } from './keypad';
import type { RollFlow } from '../../../shared/characters/rollFlow';
import type { SheetStore } from '../../../shared/characters/sheetStore';

/** What each button says, its meaning's colour, whether it is filled, whether
 *  it can be given a typed 0 (which clears temporary hit points) and what it does. */
const ACTS = {
  damage: {
    label: 'sheet.damage',
    colour: 'error',
    filled: true,
    takesZero: false,
    apply: (amount: number, _store: SheetStore, flow: RollFlow) => flow.damage(amount),
  },
  heal: {
    label: 'sheet.heal',
    colour: 'heal',
    filled: true,
    takesZero: false,
    apply: (amount: number, store: SheetStore) =>
      store.update((sheet) => withHealing(sheet, amount)),
  },
  temp: {
    label: 'sheet.tempHp',
    colour: 'primary',
    filled: false,
    takesZero: true,
    apply: (amount: number, store: SheetStore) => store.update((sheet) => setTempHp(sheet, amount)),
  },
} as const;

type Act = keyof typeof ACTS;

const KEYS = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
  ['back', 0, 'clear'],
] as const;

/** Type the amount, then tap what it is: the three buttons apply it. */
export function HpSheet({
  store,
  flow,
  close,
}: {
  store: SheetStore;
  flow: RollFlow;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  const [amount, setAmount] = useState<number | null>(null);

  function apply(act: Act) {
    ACTS[act].apply(amount ?? 0, store, flow);
    close();
  }

  return (
    <>
      <Buttons amount={amount} apply={apply} />
      <Readout amount={amount ?? 0} />
      <Pad press={(key) => setAmount((past) => keypad(past, key))} />
      <Pressable
        accessibilityRole="button"
        style={[styles.button, styles.cancel, { borderColor: palette.line }]}
        onPress={close}
      >
        <Text style={[styles.buttonText, { color: palette.text }]}>{t('sheet.cancel')}</Text>
      </Pressable>
    </>
  );
}

function Buttons({ amount, apply }: { amount: number | null; apply: (act: Act) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={[styles.row, styles.acts]}>
      {(Object.keys(ACTS) as Act[]).map((act) => {
        const { label, colour, filled, takesZero } = ACTS[act];
        const disabled = amount === null || (amount === 0 && !takesZero);
        let ink = palette[colour];
        let fill = 'transparent';
        if (filled) {
          ink = palette.surface;
          fill = palette[colour];
        }
        return (
          <Pressable
            key={act}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            style={[
              styles.button,
              styles.act,
              { backgroundColor: fill, borderColor: palette[colour] },
              disabled && styles.disabled,
            ]}
            onPress={() => apply(act)}
          >
            <Text style={[styles.buttonText, { color: ink }]}>{t(label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Readout({ amount }: { amount: number }) {
  const { palette } = useAppearance();
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.readout, { color: palette.text }]}>
      {amount}
    </Text>
  );
}

function Pad({ press }: { press: (key: number | 'back' | 'clear') => void }) {
  return (
    <View style={styles.pad}>
      {KEYS.map((row) => (
        <View key={row.join()} style={styles.row}>
          {row.map((key) => (
            <Key key={key} value={key} press={press} />
          ))}
        </View>
      ))}
    </View>
  );
}

function Key({
  value,
  press,
}: {
  value: number | 'back' | 'clear';
  press: (key: number | 'back' | 'clear') => void;
}) {
  const { palette, t } = useAppearance();
  let label: string | undefined;
  let face = <Text style={[styles.digit, { color: palette.text }]}>{value}</Text>;
  if (value === 'back') {
    label = t('mobile.backspace');
    face = <Icon name="backspace" color={palette.text} />;
  }
  if (value === 'clear') {
    face = <Text style={[styles.clear, { color: palette.text }]}>{t('mobile.clear')}</Text>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.key, { backgroundColor: palette.raised }]}
      onPress={() => press(value)}
    >
      {face}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  readout: {
    fontSize: 36,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  pad: { gap: 8 },
  key: {
    flex: 1,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  digit: { fontSize: 22, fontVariant: ['tabular-nums'] },
  clear: { fontSize: 16 },
  button: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  cancel: { borderWidth: 1 },
  // At large text sizes a button takes a second row before a word breaks.
  acts: { flexWrap: 'wrap' },
  act: { flexGrow: 1, borderWidth: 1 },
  disabled: { opacity: 0.4 },
  buttonText: { fontSize: 14, fontWeight: '500', textAlign: 'center' },
});
