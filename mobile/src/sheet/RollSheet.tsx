import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { signed } from '../../../shared/characters/derive';
import {
  diceSum,
  randomFace,
  ROLL_TICK_MS,
  ROLL_TICKS,
  type RollDie,
  type RollDisplay,
} from '../../../shared/characters/sheetDice';
import { useAppearance } from '../ui/appearance';
import { Button } from '../ui/Button';
import { Die } from '../ui/Die';
import { useReducedMotion } from '../ui/useReducedMotion';

/** A roll's result: the faces tumble for a second and settle on what was
 *  already rolled and written. */
export function RollSheet({
  card,
  close,
  onSettled,
}: {
  card: RollDisplay;
  close: () => void;
  onSettled: () => void;
}) {
  const { palette, t } = useAppearance();
  const tick = useTumble();
  const settled = tick === null;
  useEffect(() => {
    if (settled) onSettled();
  }, [settled, onSettled]);
  // Closed early, the card still writes what waited for its dice.
  useEffect(() => onSettled, [onSettled]);
  return (
    <View accessibilityLiveRegion="polite" style={styles.card}>
      <Text style={[styles.label, { color: palette.text }]}>{card.label}</Text>
      <Dice dice={card.dice} tick={tick} size={64} />
      {card.why !== undefined && (
        <Text style={[styles.why, { color: palette.muted }]}>{card.why}</Text>
      )}
      {settled && <Sum dice={card.dice} modifier={card.modifier} total={card.total} />}
      {card.extra.map((line, index) => (
        <View key={index} style={styles.extra}>
          <Text style={[styles.why, { color: palette.muted }]}>{line.label}</Text>
          <Dice dice={line.dice} tick={tick} size={44} />
          {settled && <Sum dice={line.dice} modifier={line.modifier} total={line.total} />}
        </View>
      ))}
      <Button text={t('sheet.close')} onPress={close} />
    </View>
  );
}

/** Counts the ticks of the tumble, then null. Reduced motion skips it. */
function useTumble(): number | null {
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(0);
  const rolling = !reduced && tick < ROLL_TICKS;
  useEffect(() => {
    if (!rolling) return;
    const timer = setTimeout(() => setTick((past) => past + 1), ROLL_TICK_MS);
    return () => clearTimeout(timer);
  }, [rolling, tick]);
  if (!rolling) return null;
  return tick;
}

function Dice({ dice, tick, size }: { dice: RollDie[]; tick: number | null; size: number }) {
  const paired = dice.some((die) => die.kept);
  return (
    <View style={styles.dice}>
      {dice.map((die, index) => {
        let value = die.value;
        let turn = 0;
        let kept = paired && die.kept === true;
        let side = size;
        if (paired && !kept) side = size * 0.75;
        if (tick !== null) {
          value = randomFace(die.sides, Math.random);
          turn = ((tick % 3) - 1) * 10;
          kept = false;
          side = size;
        }
        return (
          <Die key={index} sides={die.sides} value={value} size={side} rim={kept} turn={turn} />
        );
      })}
    </View>
  );
}

function Sum({ dice, modifier, total }: { dice: RollDie[]; modifier: number; total: number }) {
  const { palette } = useAppearance();
  let working = '';
  if (dice.length > 0) {
    working = `${diceSum(dice)} `;
    if (modifier !== 0) working += `${signed(modifier)} `;
    working += '= ';
  }
  return (
    <Text style={[styles.working, { color: palette.muted }]}>
      {working}
      <Text style={[styles.total, { color: palette.text }]}>{total}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: 8 },
  label: { fontSize: 16, fontWeight: '500', textAlign: 'center' },
  why: { fontSize: 14, textAlign: 'center' },
  dice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  extra: { alignItems: 'center', gap: 4 },
  working: { fontSize: 16, fontVariant: ['tabular-nums'] },
  total: { fontSize: 32, fontWeight: '500' },
});
