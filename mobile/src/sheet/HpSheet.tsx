import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { applyDamage, setTempHp, withHealing } from '../../../shared/characters/sheetHp';
import type { SheetData } from '../../../shared/models/Sheet';
import type { Translate } from '../../../shared/packs/diagnostics';
import { useAppearance } from '../ui/appearance';
import { Icon } from '../ui/Icon';
import { keypad } from './keypad';
import type { SheetStore } from './sheetStore';

/** What each tab is called, what its button says and what it does. */
const TABS = {
  damage: {
    label: 'sheet.damage',
    act: 'mobile.takeDamage',
    colour: 'error',
    change: (amount: number, translate: Translate) => (sheet: SheetData) =>
      applyDamage(sheet, amount, translate, Date.now),
  },
  heal: {
    label: 'sheet.heal',
    act: 'mobile.healAmount',
    colour: 'heal',
    change: (amount: number) => (sheet: SheetData) => withHealing(sheet, amount),
  },
  temp: {
    label: 'sheet.tempHp',
    act: 'mobile.setTemp',
    colour: 'primary',
    change: (amount: number) => (sheet: SheetData) => setTempHp(sheet, amount),
  },
} as const;

export type HpTab = keyof typeof TABS;

const KEYS = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
  ['back', 0, 'clear'],
] as const;

export function HpSheet({
  initial,
  store,
  close,
}: {
  initial: HpTab;
  store: SheetStore;
  close: () => void;
}) {
  const { translate } = useAppearance();
  const [tab, setTab] = useState(initial);
  const [amount, setAmount] = useState(0);

  function act() {
    store.update(TABS[tab].change(amount, translate));
    close();
  }

  return (
    <>
      <Tabs open={tab} choose={setTab} />
      <Readout amount={amount} />
      <Pad press={(key) => setAmount((past) => keypad(past, key))} />
      <Buttons tab={tab} amount={amount} act={act} close={close} />
    </>
  );
}

function Tabs({ open, choose }: { open: HpTab; choose: (tab: HpTab) => void }) {
  const { palette, t } = useAppearance();
  return (
    <View style={styles.row}>
      {(Object.keys(TABS) as HpTab[]).map((tab) => {
        const current = tab === open;
        let colour = palette.muted;
        if (current) {
          colour = palette.onSelected;
        }
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: current }}
            style={[
              styles.tab,
              { borderColor: palette.line },
              current && { backgroundColor: palette.selected },
            ]}
            onPress={() => choose(tab)}
          >
            <Text style={[styles.tabText, { color: colour }]}>{t(TABS[tab].label)}</Text>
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

/** Cancel on the left, the acting button on the right, in its meaning's
 *  colour. */
function Buttons({
  tab,
  amount,
  act,
  close,
}: {
  tab: HpTab;
  amount: number;
  act: () => void;
  close: () => void;
}) {
  const { palette, t } = useAppearance();
  const { act: label, colour } = TABS[tab];
  let ink = palette.surface;
  if (colour === 'primary') {
    ink = palette.onPrimary;
  }
  const disabled = amount === 0;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        style={[styles.button, styles.cancel, { borderColor: palette.line }]}
        onPress={close}
      >
        <Text style={[styles.buttonText, { color: palette.text }]}>{t('sheet.cancel')}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        style={[
          styles.button,
          styles.act,
          { backgroundColor: palette[colour] },
          disabled && styles.disabled,
        ]}
        onPress={act}
      >
        <Text style={[styles.buttonText, { color: ink }]}>{t(label, { amount })}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  tab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1,
    borderRadius: 8,
  },
  tabText: { fontSize: 14, fontWeight: '500', textAlign: 'center' },
  readout: {
    fontSize: 40,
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
  cancel: { flex: 1, borderWidth: 1 },
  act: { flex: 2 },
  disabled: { opacity: 0.4 },
  buttonText: { fontSize: 16, fontWeight: '500', textAlign: 'center' },
});
