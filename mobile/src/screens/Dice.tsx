import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { signed } from '../../../shared/characters/derive';
import {
  addCustomDie,
  addDie,
  changeModifier,
  diceRows,
  emptyFreeRoll,
  loggedRolls,
  parseSides,
  poolFormula,
  removeDie,
  rollLine,
  rollPool,
} from '../../../shared/dice/freeRoll';
import type { RollDisplay } from '../../../shared/characters/sheetDice';
import { RollSheet } from '../sheet/RollSheet';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Die } from '../ui/Die';
import { Icon } from '../ui/Icon';
import { BottomSheet } from '../ui/Sheet';

/** Dice rolled with no character. */
export function Dice() {
  const { palette, t } = useAppearance();
  const [state, setState] = useState(emptyFreeRoll);
  const [sidesText, setSidesText] = useState('');
  const formula = poolFormula(state);
  const [shown, setShown] = useState<RollDisplay>();
  const [rolling, setRolling] = useState(false);
  const settle = useCallback(() => setRolling(false), []);
  const logged = loggedRolls(state, rolling);
  const card = [styles.card, { backgroundColor: palette.card, borderColor: palette.line }];

  function roll() {
    const next = rollPool(state);
    setState(next);
    setShown(next.history[0]);
    setRolling(true);
  }

  function addCustom() {
    setState((past) => addCustomDie(past, sidesText));
    setSidesText('');
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {t('nav.dice')}
        </Text>
        <View style={styles.tray}>
          {diceRows(state).map(({ sides, count }) => {
            let border = palette.line;
            if (count > 0) border = palette.primary;
            return (
              <View key={sides} style={[styles.size, { borderColor: border }]}>
                <Die sides={sides} value={sides} size={44} />
                <Text style={{ color: palette.text }}>d{sides}</Text>
                <Stepper
                  value={String(count)}
                  lowerLabel={t('dice.remove', { die: `d${sides}` })}
                  raiseLabel={t('dice.add', { die: `d${sides}` })}
                  lowerOff={count === 0}
                  lower={() => setState((past) => removeDie(past, sides))}
                  raise={() => setState((past) => addDie(past, sides))}
                />
              </View>
            );
          })}
        </View>

        <View style={styles.row}>
          <Text style={[styles.grow, { color: palette.text }]}>{t('dice.modifier')}</Text>
          <Stepper
            value={signed(state.modifier)}
            lowerLabel={t('dice.lower')}
            raiseLabel={t('dice.raise')}
            lower={() => setState((past) => changeModifier(past, -1))}
            raise={() => setState((past) => changeModifier(past, 1))}
          />
        </View>

        <Text style={{ color: palette.text }}>{t('dice.custom')}</Text>
        <View style={styles.row}>
          <TextInput
            accessibilityLabel={t('dice.custom')}
            placeholder={t('dice.sides')}
            placeholderTextColor={palette.muted}
            cursorColor={palette.primary}
            selectionHandleColor={palette.primary}
            keyboardType="number-pad"
            style={[styles.field, { color: palette.text, borderColor: palette.line }]}
            value={sidesText}
            onChangeText={setSidesText}
          />
          <Button
            tone="outlined"
            text={t('dice.addCustom')}
            disabled={parseSides(sidesText) === null}
            onPress={addCustom}
          />
        </View>

        <View style={card}>
          <Text accessibilityRole="header" style={[styles.heading, { color: palette.muted }]}>
            {t('dice.history')}
          </Text>
          {state.history.length === 0 && (
            <Text style={{ color: palette.muted }}>{t('dice.empty')}</Text>
          )}
          {logged.map((past, index) => (
            <Text key={index} style={[styles.past, { color: palette.text }]}>
              {rollLine(past)}
            </Text>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.throw, { borderColor: palette.line }]}>
        <Text style={[styles.pool, { color: palette.text }]}>{formula}</Text>
        <Button
          large
          tone="filled"
          text={t('dice.roll')}
          disabled={formula === ''}
          onPress={roll}
        />
      </View>
      <BottomSheet visible={shown !== undefined} onClose={() => setShown(undefined)}>
        {shown !== undefined && (
          <RollSheet card={shown} close={() => setShown(undefined)} onSettled={settle} />
        )}
      </BottomSheet>
    </View>
  );
}

function Stepper({
  value,
  lowerLabel,
  raiseLabel,
  lowerOff = false,
  lower,
  raise,
}: {
  value: string;
  lowerLabel: string;
  raiseLabel: string;
  lowerOff?: boolean;
  lower: () => void;
  raise: () => void;
}) {
  const { palette } = useAppearance();
  return (
    <View style={styles.stepper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={lowerLabel}
        accessibilityState={{ disabled: lowerOff }}
        disabled={lowerOff}
        style={[styles.step, lowerOff && styles.off]}
        onPress={lower}
      >
        <Icon name="remove" color={palette.primary} />
      </Pressable>
      <Text style={[styles.count, { color: palette.text }]}>{value}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={raiseLabel}
        style={styles.step}
        onPress={raise}
      >
        <Icon name="add" color={palette.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { padding: 16, gap: 12 },
  title: { fontSize: 24 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  tray: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  size: {
    flexBasis: '30%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  count: { minWidth: 32, textAlign: 'center', fontSize: 18, fontVariant: ['tabular-nums'] },
  field: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 },
  heading: { fontSize: 12, fontWeight: '500' },
  past: { fontSize: 16, paddingVertical: 4, fontVariant: ['tabular-nums'] },
  throw: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderTopWidth: 1 },
  pool: { flex: 1, fontSize: 16, fontVariant: ['tabular-nums'] },
});
